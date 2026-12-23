import { createHash } from "node:crypto";

const configuration = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    const error = new Error("Cloudinary is not configured");
    error.code = "CLOUDINARY_NOT_CONFIGURED";
    throw error;
  }
  return {
    cloudName: CLOUDINARY_CLOUD_NAME,
    apiKey: CLOUDINARY_API_KEY,
    apiSecret: CLOUDINARY_API_SECRET,
  };
};

const signatureFor = (parameters, secret) => {
  const canonical = Object.entries(parameters)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return createHash("sha1").update(`${canonical}${secret}`).digest("hex");
};

const cloudinaryRequest = async (endpoint, body) => {
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (cause) {
    const error = new Error("Cloudinary request could not be completed", { cause });
    error.code = "CLOUDINARY_REQUEST_FAILED";
    throw error;
  }
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error(`Cloudinary returned an invalid response (${response.status})`);
    error.code = "CLOUDINARY_REQUEST_FAILED";
    throw error;
  }
  if (!response.ok || result.error) {
    const error = new Error(`Cloudinary request failed (${response.status})`);
    error.code = "CLOUDINARY_REQUEST_FAILED";
    error.status = response.status;
    throw error;
  }
  return result;
};

export const cloudinaryService = {
  async uploadImage({ buffer, mimetype, folder, publicId }) {
    const { cloudName, apiKey, apiSecret } = configuration();
    const timestamp = Math.floor(Date.now() / 1000);
    const parameters = {
      folder,
      overwrite: "false",
      public_id: publicId,
      timestamp: String(timestamp),
      unique_filename: "false",
    };
    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mimetype }), "image");
    form.append("api_key", apiKey);
    form.append("timestamp", String(timestamp));
    form.append("folder", folder);
    form.append("public_id", publicId);
    form.append("overwrite", "false");
    form.append("unique_filename", "false");
    form.append("signature", signatureFor(parameters, apiSecret));
    const result = await cloudinaryRequest(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
      form
    );
    if (typeof result.secure_url !== "string" || typeof result.public_id !== "string") {
      const error = new Error("Cloudinary upload response did not contain an image");
      error.code = "CLOUDINARY_REQUEST_FAILED";
      throw error;
    }
    return { url: result.secure_url, publicId: result.public_id };
  },

  async deleteImage(publicId) {
    const { cloudName, apiKey, apiSecret } = configuration();
    const timestamp = Math.floor(Date.now() / 1000);
    const parameters = { invalidate: "true", public_id: publicId, timestamp: String(timestamp) };
    const form = new URLSearchParams({
      api_key: apiKey,
      timestamp: String(timestamp),
      public_id: publicId,
      invalidate: "true",
      signature: signatureFor(parameters, apiSecret),
    });
    const result = await cloudinaryRequest(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`,
      form
    );
    if (!["ok", "not found"].includes(result.result)) {
      const error = new Error("Cloudinary did not confirm image deletion");
      error.code = "CLOUDINARY_DELETE_FAILED";
      throw error;
    }
  },
};

export const imageSha256 = (buffer) =>
  createHash("sha256").update(buffer).digest("hex");
