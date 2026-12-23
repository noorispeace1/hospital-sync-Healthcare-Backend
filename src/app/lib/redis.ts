import { createClient, type SetOptions } from "redis";
import config from "../config";

type MemoryEntry = {
	value: string;
	expiresAt: number | null;
};

const memoryStore = new Map<string, MemoryEntry>();
let useFallback = false;
let fallbackWarned = false;
let lastErrorMessage: string | null = null;

const MAX_RETRIES = 2;

const enableFallback = (reason: string) => {
	useFallback = true;
	if (!fallbackWarned) {
		fallbackWarned = true;
		console.warn(
			`Redis unavailable (${reason}). Falling back to in-memory store (update REDIS_* in .env for persistent Redis).`,
		);
	}
};

const isConfigMissing =
	!config.redis_host || !config.redis_port || Number.isNaN(Number(config.redis_port));

const rawClient = createClient({
	...(config.redis_user ? { username: config.redis_user } : {}),
	...(config.redis_password ? { password: config.redis_password } : {}),
	socket: {
		host: config.redis_host,
		port: Number(config.redis_port),
		connectTimeout: 5000,
		reconnectStrategy: (retries) => {
			if (useFallback || retries >= MAX_RETRIES) {
				return false;
			}
			return Math.min((retries + 1) * 300, 1500);
		},
	},
});

rawClient.on("error", (error) => {
	if (useFallback) return;
	const msg = error instanceof Error ? error.message : String(error);
	if (msg.includes("ENOTFOUND") || msg.includes("EAI_AGAIN")) {
		enableFallback(msg);
		return;
	}
	if (msg !== lastErrorMessage) {
		lastErrorMessage = msg;
		console.error("Redis Client Error (handled):", msg);
	}
});

const getFromMemory = (key: string): string | null => {
	const entry = memoryStore.get(key);
	if (!entry) return null;
	if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
		memoryStore.delete(key);
		return null;
	}
	return entry.value;
};

const setInMemory = (key: string, value: string, options?: SetOptions): string => {
	let expiresAt: number | null = null;

	const expiration = options?.expiration;
	if (expiration && typeof expiration === "object" && "type" in expiration && "value" in expiration) {
		if (expiration.type === "EX") {
			expiresAt = Date.now() + Number(expiration.value) * 1000;
		} else if (expiration.type === "PX") {
			expiresAt = Date.now() + Number(expiration.value);
		}
	} else if (typeof options?.EX === "number") {
		expiresAt = Date.now() + options.EX * 1000;
	} else if (typeof options?.PX === "number") {
		expiresAt = Date.now() + options.PX;
	}

	memoryStore.set(key, { value, expiresAt });
	return "OK";
};

const delFromMemory = (keys: string | string[]): number => {
	const list = Array.isArray(keys) ? keys : [keys];
	let count = 0;
	for (const key of list) {
		if (memoryStore.delete(key)) count += 1;
	}
	return count;
};

const ttlFromMemory = (key: string): number => {
	const entry = memoryStore.get(key);
	if (!entry) return -2;
	if (entry.expiresAt === null) return -1;
	const remainingMs = entry.expiresAt - Date.now();
	if (remainingMs <= 0) {
		memoryStore.delete(key);
		return -2;
	}
	return Math.ceil(remainingMs / 1000);
};

export const isUsingRedisFallback = () => useFallback;

export const redisClient = {
	on: rawClient.on.bind(rawClient),

	async connect(): Promise<void> {
		if (isConfigMissing) {
			enableFallback("REDIS_HOST or REDIS_PORT is missing/invalid");
			return;
		}
		if (useFallback || rawClient.isReady) return;

		try {
			await rawClient.connect();
		} catch (error) {
			const msg = error instanceof Error ? error.message : String(error);
			enableFallback(msg);
			try {
				if (rawClient.isOpen) {
					await rawClient.close();
				}
			} catch {
				// Ignore cleanup errors on failed client
			}
		}
	},

	async get(key: string): Promise<string | null> {
		if (useFallback || !rawClient.isReady) {
			return getFromMemory(key);
		}
		try {
			return await rawClient.get(key);
		} catch (error) {
			enableFallback(error instanceof Error ? error.message : String(error));
			return getFromMemory(key);
		}
	},

	async set(key: string, value: string, options?: SetOptions): Promise<string | null> {
		if (useFallback || !rawClient.isReady) {
			return setInMemory(key, value, options);
		}
		try {
			return await rawClient.set(key, value, options);
		} catch (error) {
			enableFallback(error instanceof Error ? error.message : String(error));
			return setInMemory(key, value, options);
		}
	},

	async del(keys: string | string[]): Promise<number> {
		if (useFallback || !rawClient.isReady) {
			return delFromMemory(keys);
		}
		try {
			return await rawClient.del(keys);
		} catch (error) {
			enableFallback(error instanceof Error ? error.message : String(error));
			return delFromMemory(keys);
		}
	},

	async ttl(key: string): Promise<number> {
		if (useFallback || !rawClient.isReady) {
			return ttlFromMemory(key);
		}
		try {
			return await rawClient.ttl(key);
		} catch (error) {
			enableFallback(error instanceof Error ? error.message : String(error));
			return ttlFromMemory(key);
		}
	},
};
