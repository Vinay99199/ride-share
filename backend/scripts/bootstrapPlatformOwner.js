import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import PlatformBootstrap from "../src/models/PlatformBootstrap.js";
import User from "../src/models/User.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strongPassword =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export const bootstrapPlatformOwner = async ({
  UserModel = User,
  BootstrapModel = PlatformBootstrap,
  bcryptLibrary = bcrypt,
  env = process.env,
  claimId = randomUUID(),
} = {}) => {
  const name = env.PLATFORM_OWNER_NAME?.trim();
  const email = env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
  const phone = env.PLATFORM_OWNER_PHONE?.trim();
  const password = env.PLATFORM_OWNER_PASSWORD;

  if (
    !name ||
    name.length > 120 ||
    !email ||
    email.length > 254 ||
    !emailPattern.test(email) ||
    !phone ||
    phone.length < 3 ||
    phone.length > 30 ||
    !/^[+0-9().\-\s]+$/.test(phone) ||
    typeof password !== "string" ||
    !strongPassword.test(password)
  ) {
    throw new Error(
      "Set valid PLATFORM_OWNER_NAME, PLATFORM_OWNER_EMAIL, PLATFORM_OWNER_PHONE, and a strong PLATFORM_OWNER_PASSWORD"
    );
  }

  if (await UserModel.countDocuments({ role: "superAdmin" })) {
    throw new Error("A Super Admin already exists; bootstrap is one-time only");
  }

  try {
    await BootstrapModel.create({ _id: "super-admin", claimId });
  } catch (error) {
    if (error.code === 11000) {
      throw new Error("Platform-owner bootstrap is already complete or in progress");
    }
    throw error;
  }

  try {
    if (await UserModel.countDocuments({ role: "superAdmin" })) {
      throw new Error("A Super Admin already exists; bootstrap is one-time only");
    }

    const user = await UserModel.create({
      name,
      email,
      phone,
      password: await bcryptLibrary.hash(password, 12),
      role: "superAdmin",
      isActive: true,
      isEmailVerified: true,
      authVersion: 0,
    });
    await BootstrapModel.updateOne(
      { _id: "super-admin", claimId },
      { $set: { owner: user._id } }
    );
    return { id: String(user._id), email: user.email };
  } catch (error) {
    await BootstrapModel.deleteOne({ _id: "super-admin", claimId });
    throw error;
  }
};

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI must be configured before bootstrapping the platform owner");
  }
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const owner = await bootstrapPlatformOwner();
    console.log(`Platform owner provisioned: ${owner.email}`);
  } finally {
    await mongoose.disconnect();
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error("Platform-owner bootstrap failed:", error.message);
    process.exitCode = 1;
  });
}
