import bcrypt from "bcryptjs";
import type { UploadApiResponse } from "cloudinary";
import crypto from "crypto";
import { addDays, startOfDay } from "date-fns";
import ejs from "ejs";
import httpStatus from "http-status";
import path from "path";
import {
  DoctorVerificationStatus,
  Role,
  ScheduleStatus,
  UserStatus,
} from "../../../generated/prisma/enums";
import { DoctorWhereInput } from "../../../generated/prisma/models";
import config from "../../config";
import { IQuery } from "../../interfaces";
import { cloudinary } from "../../lib/cloudinary";
import { transporter } from "../../lib/nodemailer";
import { prisma } from "../../lib/prisma";
import { redisClient } from "../../lib/redis";
import { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import {
  IApplyAsDoctorPayload,
  IApproveDoctorPayload,
  IUpdateDoctorProfilePayload,
  IVerifyDoctorEmailPayload,
} from "./doctor.interface";
import generateRandomPassword from "../../utils/randomPassword";
import { upsertDoctorEmbedding } from "../chat/chat.indexer";

const applyAsDoctor = async (
  payload: IApplyAsDoctorPayload,
  resume: Express.Multer.File | null,
  additionalFiles: Express.Multer.File[],
) => {
  const email = payload.user.email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email },
    include: { doctor: true },
  });

  if (existingUser) {
    if (
      existingUser.role === Role.ADMIN ||
      existingUser.role === Role.SUPER_ADMIN
    ) {
      throw new AppError(
        httpStatus.CONFLICT,
        "Admin accounts cannot apply as a doctor. Please use another email.",
      );
    }

    if (
      existingUser.doctor &&
      !existingUser.doctor.isDeleted &&
      existingUser.doctor.verificationStatus ===
        DoctorVerificationStatus.APPROVED
    ) {
      throw new AppError(
        httpStatus.CONFLICT,
        "A doctor account is already approved with this email. Please log in.",
      );
    }

    if (
      existingUser.doctor &&
      !existingUser.doctor.isDeleted &&
      existingUser.doctor.verificationStatus ===
        DoctorVerificationStatus.PENDING &&
      existingUser.emailVerified
    ) {
      throw new AppError(
        httpStatus.CONFLICT,
        "Your doctor application is already pending admin review.",
      );
    }
  }

  let resumeUrl = existingUser?.doctor?.resume || "";
  let resumePublicId = existingUser?.doctor?.resumePublicId || "";

  if (resume?.buffer) {
    const resumeUploadResult = await new Promise<UploadApiResponse>(
      (resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              resource_type: "auto",
            },
            async (error, result) => {
              if (error) {
                return reject(error);
              }
              if (!result) {
                return reject(
                  new AppError(
                    httpStatus.INTERNAL_SERVER_ERROR,
                    "No result returned from Cloudinary",
                  ),
                );
              }
              resolve(result);
            },
          )
          .end(resume.buffer);
      },
    );
    resumeUrl = resumeUploadResult.secure_url;
    resumePublicId = resumeUploadResult.public_id;
  }

  const additionalFilesUploadResults = await Promise.all(
    additionalFiles.map((file) => {
      return new Promise<UploadApiResponse>((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              resource_type: "auto",
            },
            async (error, result) => {
              if (error) {
                return reject(error);
              }
              if (!result) {
                return reject(new Error("No result returned from Cloudinary"));
              }
              resolve(result);
            },
          )
          .end(file.buffer);
      });
    }),
  );

  const uploadedAdditionalFiles = additionalFilesUploadResults.map((file) => ({
    url: file.secure_url,
    publicId: file.public_id,
  }));

  const doctorApplication = existingUser
    ? await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          name: payload.user.name,
          isDeleted: false,
          deletedAt: null,
          status: UserStatus.ACTIVE,
          doctor: {
            upsert: {
              create: {
                name: payload.user.name,
                email,
                ...payload.doctor,
                resume: resumeUrl,
                resumePublicId,
                additionalFiles: uploadedAdditionalFiles,
                verificationStatus: DoctorVerificationStatus.PENDING,
                rejectionReason: null,
                isDeleted: false,
                deletedAt: null,
              },
              update: {
                name: payload.user.name,
                email,
                ...payload.doctor,
                resume: resumeUrl,
                resumePublicId,
                additionalFiles: uploadedAdditionalFiles,
                verificationStatus: DoctorVerificationStatus.PENDING,
                rejectionReason: null,
                isDeleted: false,
                deletedAt: null,
              },
            },
          },
        },
        include: { doctor: true },
      })
    : await prisma.user.create({
        data: {
          name: payload.user.name,
          email,
          role: Role.DOCTOR,
          needPasswordChange: true,
          doctor: {
            create: {
              name: payload.user.name,
              email,
              ...payload.doctor,
              resume: resumeUrl,
              resumePublicId,
              additionalFiles: uploadedAdditionalFiles,
            },
          },
        },
        include: {
          doctor: true,
        },
      });

  const expirationSeconds = 60 * 60;

  const otpKey = `doctor-application-otp:${email}`;
  const otpValue = crypto.randomInt(100000, 1000000).toString();

  if (config.node_env === "development")
    console.log(`[dev] Doctor application OTP for ${email}: ${otpValue}`);

  await redisClient.set(otpKey, otpValue, {
    expiration: {
      type: "EX",
      value: expirationSeconds,
    },
  });

  const tempatePath = path.join(
    process.cwd(),
    "src/app/templates/registration-user-otp.ejs",
  );

  const templateData = {
    name: payload.user.name,
    email,
    otp: otpValue,
    expirationMinutes: expirationSeconds / 60,
  };

  const html = await ejs.renderFile(tempatePath, templateData);

  try {
    await transporter.sendMail({
      from: config.email_sender,
      to: email,
      subject: "Doctor Application - Email Verification",
      html,
    });
  } catch (mailError) {
    console.error("Failed to send doctor application OTP email:", mailError);
  }

  return doctorApplication;
};

const verifyDoctorEmail = async (payload: IVerifyDoctorEmailPayload) => {
  const otp = payload.otp;
  const email = payload.email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email },
    include: { doctor: true },
  });

  if (!existingUser || !existingUser.doctor) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Doctor Application Not Found. Please Apply Again.",
    );
  }

  if (existingUser.emailVerified) {
    throw new AppError(httpStatus.CONFLICT, "Email Already Verified");
  }

  const otpKey = `doctor-application-otp:${email}`;

  const redisOtp = await redisClient.get(otpKey);

  if (!redisOtp) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "OTP Expired. Your Application Window Has Closed, Please Apply Again.",
    );
  }

  if (redisOtp !== otp) {
    throw new AppError(httpStatus.BAD_REQUEST, "OTP Does Not Match");
  }

  await redisClient.del(otpKey);

  const verifiedUser = await prisma.user.update({
    where: { id: existingUser.id },
    data: { emailVerified: true },
    omit: { password: true },
    include: { doctor: true },
  });

  return verifiedUser;
};

const approveDoctor = async (
  payload: IApproveDoctorPayload,
  reviewer: RequestUser,
) => {
  const { doctorId, verificationStatus, rejectionReason } = payload;

  const existingDoctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    include: { user: true },
  });

  if (!existingDoctor) {
    throw new AppError(httpStatus.NOT_FOUND, "Doctor Application Not Found");
  }

  if (existingDoctor.isDeleted) {
    throw new AppError(httpStatus.GONE, "Doctor Application Has Been Deleted");
  }

  if (existingDoctor.verificationStatus !== DoctorVerificationStatus.PENDING) {
    throw new AppError(
      httpStatus.CONFLICT,
      `Doctor Application Has Already Been ${existingDoctor.verificationStatus.toLowerCase()}`,
    );
  }

  if (
    verificationStatus === DoctorVerificationStatus.REJECTED &&
    !rejectionReason
  ) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Rejection Reason Is Required When Rejecting A Doctor Application",
    );
  }

  const isApproved = verificationStatus === DoctorVerificationStatus.APPROVED;

  const randomDoctorPassword = isApproved
    ? generateRandomPassword()
    : undefined;

  if (config.node_env === "development" && randomDoctorPassword) {
    console.log(`[dev] Random Password plain text: ${randomDoctorPassword}`);
  }

  const hashedPassword = randomDoctorPassword
    ? await bcrypt.hash(randomDoctorPassword, Number(config.bcrypt_salt_rounds))
    : undefined;

  const updatedDoctor = await prisma.doctor.update({
    where: { id: doctorId },
    data: {
      verificationStatus,
      rejectionReason:
        verificationStatus === DoctorVerificationStatus.REJECTED
          ? rejectionReason
          : null,
      reviewedBy: reviewer.userId,
      reviewedAt: new Date(),
      ...(isApproved
        ? {
            user: {
              update: {
                role: Role.DOCTOR,
                emailVerified: true,
                status: UserStatus.ACTIVE,
                isDeleted: false,
                ...(hashedPassword ? { password: hashedPassword } : {}),
              },
            },
          }
        : {}),
    },
  });

  syncDoctorEmbedding(updatedDoctor.id);

  const tempatePath = path.join(
    process.cwd(),
    `src/app/templates/${
      isApproved
        ? "doctor-application-approved.ejs"
        : "doctor-application-rejected.ejs"
    }`,
  );

  const templateData = {
    name: updatedDoctor.name,
    reason: updatedDoctor.rejectionReason,
    password: isApproved ? randomDoctorPassword : undefined,
  };

  const html = await ejs.renderFile(tempatePath, templateData);

  try {
    await transporter.sendMail({
      from: config.email_sender,
      to: updatedDoctor.email,
      subject: isApproved
        ? "Your Doctor Application Has Been Approved"
        : "Your Doctor Application Has Been Rejected",
      html,
    });
  } catch (mailError) {
    console.error("Failed to send doctor approval/rejection email:", mailError);
  }

  return updatedDoctor;
};

const getAllDoctors = async (query: IQuery) => {
  const limit = query.limit ? Number(query.limit) : 10;
  const page = query.page ? Number(query.page) : 1;
  const skip = (page - 1) * limit;
  const sortBy = query.sortBy ? query.sortBy : "createdAt";
  const sortOrder = query.sortOrder ? query.sortOrder : "desc";

  const andConditions: DoctorWhereInput[] = [];

  //Searching
  if (query.searchTerm) {
    andConditions.push({
      OR: [
        { name: { contains: query.searchTerm, mode: "insensitive" } },
        { email: { contains: query.searchTerm, mode: "insensitive" } },
        {
          specialization: {
            contains: query.searchTerm,
            mode: "insensitive",
          },
        },
        {
          licenseNumber: {
            contains: query.searchTerm,
            mode: "insensitive",
          },
        },
      ],
    });
  }

  //filtering
  if (query.specialization) {
    andConditions.push({
      specialization: { equals: query.specialization, mode: "insensitive" },
    });
  }

  if (query.email) {
    andConditions.push({
      email: { contains: query.email, mode: "insensitive" },
    });
  }

  if (query.licenseNumber) {
    andConditions.push({
      licenseNumber: { equals: query.licenseNumber, mode: "insensitive" },
    });
  }

  if (query.verificationStatus) {
    andConditions.push({
      verificationStatus: query.verificationStatus as DoctorVerificationStatus,
    });
  }

  andConditions.push({ isDeleted: false });

  const allDoctors = await prisma.doctor.findMany({
    where: {
      AND: andConditions.length > 0 ? andConditions : undefined,
    },

    take: limit,
    skip: skip,

    orderBy: {
      // sortBy : sortOrder
      [sortBy]: sortOrder,
    },

    include: {
      user: {
        omit: {
          password: true,
        },
      },

      // schedules: true,
      // appointments: true
      // prescriptions: true
    },
  });

  const totalDoctorCount = await prisma.doctor.count({
    where: {
      AND: andConditions,
    },
  });

  return {
    data: allDoctors,
    meta: {
      page: page,
      limit: limit,
      total: totalDoctorCount,
      totalPages: Math.ceil(totalDoctorCount / limit),
    },
  };
};

const updateDoctorProfile = async (
  payload: IUpdateDoctorProfilePayload,
  user: RequestUser,
) => {
  const existingDoctor = await prisma.doctor.findUnique({
    where: { userId: user.userId },
  });

  if (!existingDoctor) {
    throw new AppError(httpStatus.NOT_FOUND, "Doctor Profile Not Found");
  }

  const updatedDoctor = await prisma.doctor.update({
    where: { id: existingDoctor.id },
    data: payload,
  });

  syncDoctorEmbedding(updatedDoctor.id);

  return updatedDoctor;
};

// Fields safe to expose on the public (unauthenticated) doctor-discovery endpoints.
// Deliberately excludes resume/additionalFiles, verification review metadata, and
// anything relation/auth related (user, userId, isDeleted, deletedAt...).

const getAvailableDoctorByTodaysSchedule = async (query: IQuery) => {
  const limit = query.limit ? Number(query.limit) : 10;
  const page = query.page ? Number(query.page) : 1;
  const skip = (page - 1) * limit;
  const sortBy = query.sortBy ? query.sortBy : "createdAt";
  const sortOrder = query.sortOrder ? query.sortOrder : "desc";

  const now = new Date();
  const startOfToday = startOfDay(now);
  const startOfTomorrow = addDays(startOfToday, 1);

  // A doctor is "available today" if they have at least one published,
  // not-yet-ended schedule today with open slots left.

  const andConditions: DoctorWhereInput[] = [
    { isDeleted: false },
    { verificationStatus: DoctorVerificationStatus.APPROVED },
    {
      schedules: {
        some: {
          isDeleted: false,
          status: ScheduleStatus.PUBLISHED,
          availableSlots: { gt: 0 },
          startDateTime: {
            gte: startOfToday,
            lt: startOfTomorrow,
          },
          endDateTime: { gt: now },
        },
      },
    },
  ];

  if (query.searchTerm) {
    andConditions.push({
      OR: [
        { name: { contains: query.searchTerm, mode: "insensitive" } },
        { specialization: { contains: query.searchTerm, mode: "insensitive" } },
      ],
    });
  }

  if (query.specialization) {
    andConditions.push({
      specialization: { equals: query.specialization, mode: "insensitive" },
    });
  }

  const fetchAvailableDoctors = async () => {
    const [doctors, count] = await Promise.all([
      prisma.doctor.findMany({
        where: {
          AND: andConditions,
        },

        take: limit,
        skip,

        orderBy: {
          [sortBy]: sortOrder,
        },

        select: {
          id: true,
          name: true,
          specialization: true,
          licenseNumber: true,
          qualifications: true,
          experienceYears: true,
          bio: true,
          consultationFee: true,
          createdAt: true,
          schedules: {
            where: {
              isDeleted: false,
              status: ScheduleStatus.PUBLISHED,
              availableSlots: { gt: 0 },
              startDateTime: {
                gte: startOfToday,
                lt: startOfTomorrow,
              },
              endDateTime: { gt: now },
            },
            orderBy: { startDateTime: "asc" },
            select: {
              id: true,
              startDateTime: true,
              endDateTime: true,
              availableSlots: true,
              totalSlots: true,
            },
          },
        },
      }),
      prisma.doctor.count({
        where: { AND: andConditions },
      }),
    ]);

    return { doctors, count };
  };

  let availableDoctors: Awaited<ReturnType<typeof fetchAvailableDoctors>>["doctors"] = [];
  let totalAvailableDoctorCount = 0;

  try {
    const result = await fetchAvailableDoctors();
    availableDoctors = result.doctors;
    totalAvailableDoctorCount = result.count;
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (code === "P1001" || code === "P1008" || code === "P1017") {
      // One short retry for Neon cold-start / transient network reconnect
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const retryResult = await fetchAvailableDoctors();
        availableDoctors = retryResult.doctors;
        totalAvailableDoctorCount = retryResult.count;
      } catch (retryError: unknown) {
        console.warn(
          "[doctor] Database temporarily unreachable for today's schedules:",
          retryError instanceof Error ? retryError.message : retryError,
        );
      }
    } else {
      throw error;
    }
  }

  return {
    data: availableDoctors,
    meta: {
      page,
      limit,
      total: totalAvailableDoctorCount,
      totalPages: Math.ceil(totalAvailableDoctorCount / limit),
    },
  };
};

const getAllDoctorsListPublic = async (query: IQuery) => {
  const limit = query.limit ? Number(query.limit) : 10;
  const page = query.page ? Number(query.page) : 1;
  const skip = (page - 1) * limit;
  const sortBy = query.sortBy ? query.sortBy : "createdAt";
  const sortOrder = query.sortOrder ? query.sortOrder : "desc";

  const andConditions: DoctorWhereInput[] = [
    { isDeleted: false },
    { verificationStatus: DoctorVerificationStatus.APPROVED },
  ];

  if (query.searchTerm) {
    andConditions.push({
      OR: [
        { name: { contains: query.searchTerm, mode: "insensitive" } },
        { specialization: { contains: query.searchTerm, mode: "insensitive" } },
        { qualifications: { contains: query.searchTerm, mode: "insensitive" } },
      ],
    });
  }

  if (query.specialization) {
    andConditions.push({
      specialization: { equals: query.specialization, mode: "insensitive" },
    });
  }

  const allDoctors = await prisma.doctor.findMany({
    where: {
      AND: andConditions,
    },

    take: limit,
    skip,

    orderBy: {
      [sortBy]: sortOrder,
    },

    select: {
      id: true,
      name: true,
      specialization: true,
      licenseNumber: true,
      qualifications: true,
      experienceYears: true,
      bio: true,
      consultationFee: true,
      createdAt: true,
    },
  });

  const totalDoctorCount = await prisma.doctor.count({
    where: { AND: andConditions },
  });

  return {
    data: allDoctors,
    meta: {
      page,
      limit,
      total: totalDoctorCount,
      totalPages: Math.ceil(totalDoctorCount / limit),
    },
  };
};

const getSingleDoctorPublicProfile = async (doctorId: string) => {
  const doctor = await prisma.doctor.findUnique({
    where: {
      id: doctorId,
      isDeleted: false,
      verificationStatus: DoctorVerificationStatus.APPROVED,
    },
    select: {
      id: true,
      name: true,
      specialization: true,
      licenseNumber: true,
      qualifications: true,
      experienceYears: true,
      bio: true,
      consultationFee: true,
      createdAt: true,
    },
  });

  if (!doctor) {
    throw new AppError(httpStatus.NOT_FOUND, "Doctor Not Found");
  }

  return doctor;
};

const syncDoctorEmbedding = (doctorId: string) => {
  upsertDoctorEmbedding(doctorId).catch((error) =>
    console.error("Chat: failed to index doctor", error),
  );
};

const updateDoctorStatus = async (
  doctorId: string,
  status: UserStatus,
) => {
  if (status !== UserStatus.ACTIVE && status !== UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Status must be either ACTIVE or BLOCKED",
    );
  }

  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    include: { user: true },
  });

  if (!doctor || doctor.isDeleted) {
    throw new AppError(httpStatus.NOT_FOUND, "Doctor Not Found");
  }

  await prisma.user.update({
    where: { id: doctor.userId },
    data: { status },
  });

  syncDoctorEmbedding(doctor.id);

  return prisma.doctor.findUnique({
    where: { id: doctor.id },
    include: {
      user: {
        omit: { password: true },
      },
    },
  });
};

const deleteDoctor = async (doctorId: string) => {
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
  });

  if (!doctor || doctor.isDeleted) {
    throw new AppError(httpStatus.NOT_FOUND, "Doctor Not Found");
  }

  const now = new Date();

  await prisma.$transaction([
    prisma.doctor.update({
      where: { id: doctor.id },
      data: {
        isDeleted: true,
        deletedAt: now,
      },
    }),
    prisma.user.update({
      where: { id: doctor.userId },
      data: {
        isDeleted: true,
        status: UserStatus.DELETED,
        deletedAt: now,
      },
    }),
  ]);

  syncDoctorEmbedding(doctor.id);

  return { id: doctor.id, isDeleted: true };
};

export const DoctorServices = {
  applyAsDoctor,
  verifyDoctorEmail,
  approveDoctor,
  getAllDoctors,
  updateDoctorProfile,
  getAvailableDoctorByTodaysSchedule,
  getAllDoctorsListPublic,
  getSingleDoctorPublicProfile,
  updateDoctorStatus,
  deleteDoctor,
};
