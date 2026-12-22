import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import type { IRequestUser } from "./auth.interface";
import { AuthService } from "./auth.service";
import config from "../../config";

const registerPatient = catchAsync(async (req: Request, res: Response) => {
  // const payload = PatientValidation.PatientRegistrationZodSchema.safeParse(req.body);

  // if(!payload.success){
  // 	console.log(payload.error);
  // 	console.log(payload.error.issues);

  // 	throw new Error(payload.error.issues[0].message)
  // }

  // console.log(payload);

  const payload = req.body;

  await AuthService.registerPatient(payload);

  // const { accessToken, refreshToken, user, patient } = result;

  // res.cookie("accessToken", accessToken, {
  // 	httpOnly: true,
  // 	secure: false,
  // 	sameSite: "none",
  // 	maxAge: 1000 * 60 * 60 * 24, // 24 hour or 1 day
  // });
  // res.cookie("refreshToken", refreshToken, {
  // 	httpOnly: true,
  // 	secure: false,
  // 	sameSite: "none",
  // 	maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  // });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Verification OTP Sent",
    data: null,
  });
});
const verifyPatientEmail = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body;

  const result = await AuthService.verifyPatientEmail(payload);

  const { accessToken, refreshToken, user, patient } = result;

  res.cookie("accessToken", accessToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24, // 24 hour or 1 day
  });
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Email Verified Successfully",
    data: {
      accessToken,
      refreshToken,
      user,
      patient,
    },
  });
});

const loginUser = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body;
  const result = await AuthService.loginUser(payload);
  const { accessToken, refreshToken } = result;

  res.cookie("accessToken", accessToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24, // 24 hour or 1 day
  });
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User logged in successfully",
    data: {
      accessToken,
      refreshToken,
    },
  });
});

const getMe = catchAsync(async (req: Request, res: Response) => {
  const user = req.user as unknown as IRequestUser;

  if (!user) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "User information is missing in the request",
    );
  }

  const result = await AuthService.getMe(user);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User profile fetched successfully",
    data: result,
  });
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
  if (!req.cookies.refreshToken) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Refresh token is missing");
  }
  const result = await AuthService.refreshToken(req.cookies.refreshToken);
  const { accessToken, refreshToken: newRefreshToken } = result;

  res.cookie("accessToken", accessToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24, // 24 hour or 1 day
  });
  res.cookie("refreshToken", newRefreshToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "New tokens generated successfully",
    data: {
      accessToken,
      refreshToken: newRefreshToken,
    },
  });
});
const googleLogin = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body;

  const result = await AuthService.googleLogin(payload);

  const { accessToken, refreshToken, user } = result;

  res.cookie("accessToken", accessToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24, // 24 hour or 1 day
  });
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: config.node_env === "development" ? "lax" : "none",
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Google login successful",
    data: {
      accessToken,
      refreshToken,
      user,
    },
  });
});
const forgotPassword = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body;

  await AuthService.forgotPassword(payload);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `OTP Sent To Email : ${payload.email}`,
    data: null,
  });
});
const resetPassword = catchAsync(async (req: Request, res: Response) => {
  const payload = req.body;

  await AuthService.resetPassword(payload);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Password Changed Successfully",
    data: null,
  });
});

const logout = catchAsync(async (_req: Request, res: Response) => {
  const cookieOpts = {
    httpOnly: true,
    secure: config.node_env === "development" ? false : true,
    sameSite: (config.node_env === "development" ? "lax" : "none") as
      | "lax"
      | "none",
  };
  res.clearCookie("accessToken", cookieOpts);
  res.clearCookie("refreshToken", cookieOpts);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User Logged Out Successfully",
    data: null,
  });
});

const getGoogleRedirectUri = (req: Request) => {
  if (config.google_callback_url) {
    return config.google_callback_url.replace(/\/+$/, "");
  }
  const frontendOrigin = (config.frontend_url || "http://localhost:3000")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");
  if (config.node_env === "development" && !process.env.VERCEL) {
    const port = config.port || "5000";
    return `http://localhost:${port}/api/v1/auth/google/callback`;
  }
  // Use frontend proxy origin on Vercel so auth cookies are first-party for Next.js proxy.ts
  void req;
  return `${frontendOrigin}/api/v1/auth/google/callback`;
};

const getSafeRedirectPath = (value: unknown): string => {
  if (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/patient")
  ) {
    return value;
  }
  return "";
};

const googleRedirect = catchAsync(async (req: Request, res: Response) => {
  if (!config.google_client_id) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Google Client ID is not configured",
    );
  }

  const redirectUri = getGoogleRedirectUri(req);
  const safeNext = getSafeRedirectPath(req.query.redirect);
  const state = Buffer.from(JSON.stringify({ next: safeNext })).toString(
    "base64url",
  );

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", config.google_client_id);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("prompt", "select_account");
  authUrl.searchParams.set("access_type", "online");
  authUrl.searchParams.set("state", state);

  return res.redirect(authUrl.toString());
});

const googleCallback = catchAsync(async (req: Request, res: Response) => {
  const frontendOrigin = (config.frontend_url || "http://localhost:3000")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");

  const redirectWithError = (message: string) => {
    const loginUrl = new URL("/login", frontendOrigin);
    loginUrl.searchParams.set("oauthError", message);
    return res.redirect(loginUrl.toString());
  };

  if (req.query.error) {
    return redirectWithError(
      typeof req.query.error === "string"
        ? `Google sign-in cancelled (${req.query.error})`
        : "Google sign-in was cancelled",
    );
  }

  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (!code) {
    return redirectWithError("Missing authorization code from Google");
  }

  if (!config.google_client_id || !config.google_client_secret) {
    return redirectWithError("Google OAuth secret is not configured on server");
  }

  let nextPath = "";
  if (typeof req.query.state === "string" && req.query.state) {
    try {
      const parsed = JSON.parse(
        Buffer.from(req.query.state, "base64url").toString("utf8"),
      );
      nextPath = getSafeRedirectPath(parsed?.next);
    } catch {
      nextPath = "";
    }
  }

  try {
    const redirectUri = getGoogleRedirectUri(req);
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.google_client_id,
        client_secret: config.google_client_secret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenData = (await tokenRes.json()) as {
      id_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenData.id_token) {
      console.error("[googleCallback] Token exchange failed:", tokenData);
      return redirectWithError(
        tokenData.error_description ||
          tokenData.error ||
          "Failed to verify Google account",
      );
    }

    const result = await AuthService.googleLogin({
      idToken: tokenData.id_token,
    });
    const { accessToken, refreshToken, user } = result;
    const isProd = config.node_env !== "development" || Boolean(process.env.VERCEL);

    res.cookie("accessToken", accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? "lax" : "lax",
      maxAge: 1000 * 60 * 60 * 24,
    });
    res.cookie("refreshToken", refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? "lax" : "lax",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    });

    let target = "/";
    if (user?.role === "SUPER_ADMIN" || user?.role === "ADMIN") {
      target = "/admin";
    } else if (user?.role === "DOCTOR") {
      target = "/doctor";
    } else if (nextPath) {
      target = nextPath;
    }

    return res.redirect(`${frontendOrigin}${target}`);
  } catch (err: any) {
    console.error("[googleCallback] Error:", err);
    return redirectWithError(
      err?.message || "Google sign-in failed. Please try again.",
    );
  }
});

export const AuthController = {
  registerPatient,
  verifyPatientEmail,
  loginUser,
  getMe,
  refreshToken,
  googleLogin,
  googleRedirect,
  googleCallback,
  forgotPassword,
  resetPassword,
  logout,
};
