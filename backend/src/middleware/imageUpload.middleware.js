import multer from "multer";

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxImageSize, files: 1, fields: 0 },
  fileFilter: (req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      const error = new Error("Only JPG, JPEG, PNG, and WebP images are supported");
      error.code = "UNSUPPORTED_IMAGE_TYPE";
      return callback(error);
    }
    return callback(null, true);
  },
});

export const parseImageUpload = (req, res, next) => {
  upload.single("image")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ success: false, message: "Image must be 5 MB or smaller" });
    }
    if (error.code === "UNSUPPORTED_IMAGE_TYPE") {
      return res.status(415).json({ success: false, message: error.message });
    }
    return res.status(400).json({ success: false, message: "Invalid image upload request" });
  });
};

export const MAX_IMAGE_SIZE_BYTES = maxImageSize;
