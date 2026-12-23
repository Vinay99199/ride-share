import assert from "node:assert/strict";
import express from "express";
import { createServer } from "node:http";
import test from "node:test";
import { createImageManagementController } from "../src/controllers/imageManagement.controller.js";
import { imageSha256 } from "../src/services/cloudinary.service.js";
import { parseImageUpload } from "../src/middleware/imageUpload.middleware.js";

const validPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const modelFor = (record) => ({
  findById: () => ({ select: async () => record }),
});

const file = (buffer = validPng, mimetype = "image/png") => ({ buffer, mimetype });

test("profile photo replacement persists before deleting the previous Cloudinary asset", async () => {
  const sequence = [];
  const user = {
    _id: "user-123",
    profileImageUrl: "https://cloudinary.example/old.png",
    profileImagePublicId: "avonex/profile-photos/user-123/old",
    profileImageHash: "old-hash",
    async save() { sequence.push("save"); },
  };
  const storage = {
    async uploadImage(input) {
      sequence.push("upload");
      assert.equal(input.folder, "avonex/profile-photos");
      assert.equal(input.publicId, "user-123/new-image");
      return { url: "https://cloudinary.example/new.png", publicId: "avonex/profile-photos/user-123/new-image" };
    },
    async deleteImage(publicId) {
      sequence.push(`delete:${publicId}`);
    },
  };
  const controller = createImageManagementController({
    UserModel: modelFor(user),
    storage,
    idGenerator: () => "new-image",
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadPersonalImage(
    { user: { _id: "user-123", role: "driver" }, file: file() },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(user.profileImageUrl, "https://cloudinary.example/new.png");
  assert.deepEqual(sequence, [
    "upload",
    "save",
    "delete:avonex/profile-photos/user-123/old",
  ]);
});

test("photo removal saves the empty value before deleting only its database-owned asset", async () => {
  const sequence = [];
  const user = {
    _id: "user-123",
    profileImageUrl: "https://cloudinary.example/current.png",
    profileImagePublicId: "avonex/profile-photos/user-123/current",
    profileImageHash: imageSha256(validPng),
    async save() { sequence.push("save"); },
  };
  const controller = createImageManagementController({
    UserModel: modelFor(user),
    storage: {
      async deleteImage(publicId) { sequence.push(`delete:${publicId}`); },
    },
    logger: { error() {} },
  });
  const res = response();

  await controller.removePersonalImage({
    user: { _id: "user-123", role: "organizationSubAdmin" },
    body: { publicId: "some-other-users-image" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(user.profileImageUrl, undefined);
  assert.deepEqual(sequence, [
    "save",
    "delete:avonex/profile-photos/user-123/current",
  ]);
});

test("Cloudinary cleanup failures are reported after a successful photo removal", async () => {
  const user = {
    _id: "user-123",
    profileImageUrl: "https://cloudinary.example/current.png",
    profileImagePublicId: "avonex/profile-photos/user-123/current",
    async save() {},
  };
  const controller = createImageManagementController({
    UserModel: modelFor(user),
    storage: {
      async deleteImage() { throw new Error("Cloudinary unavailable"); },
    },
    logger: { error() {} },
  });
  const res = response();

  await controller.removePersonalImage(
    { user: { _id: "user-123", role: "passenger" } },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.cleanupWarning, true);
  assert.match(res.body.message, /could not be cleaned up/);
});

test("a failed profile photo database update preserves the existing asset and cleans the new upload", async () => {
  const deleted = [];
  const user = {
    _id: "user-123",
    profileImageUrl: "https://cloudinary.example/old.png",
    profileImagePublicId: "avonex/profile-photos/user-123/old",
    profileImageHash: "old-hash",
    async save() { throw new Error("database write failed"); },
  };
  const controller = createImageManagementController({
    UserModel: modelFor(user),
    storage: {
      async uploadImage() {
        return { url: "https://cloudinary.example/new.png", publicId: "new-image" };
      },
      async deleteImage(publicId) { deleted.push(publicId); },
    },
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadPersonalImage(
    { user: { _id: "user-123", role: "driver" }, file: file() },
    res
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(deleted, ["new-image"]);
});

test("each authenticated AVONEX role can update its personal photo, with Platform Owner MFA enforced", async () => {
  for (const role of [
    "user",
    "passenger",
    "driver",
    "organization",
    "organizationAdmin",
    "organizationSubAdmin",
    "superAdmin",
  ]) {
    let uploads = 0;
    const user = {
      _id: `${role}-user`,
      async save() {},
    };
    const controller = createImageManagementController({
      UserModel: modelFor(user),
      storage: {
        async uploadImage() {
          uploads += 1;
          return { url: "https://cloudinary.example/profile.png", publicId: "profile-image" };
        },
      },
      logger: { error() {} },
    });
    const res = response();
    await controller.uploadPersonalImage(
      {
        user: { _id: user._id, role, mfaEnabled: role === "superAdmin" },
        mfaVerified: role === "superAdmin",
        file: file(),
      },
      res
    );
    assert.equal(res.statusCode, 200, `${role} should be able to update their own photo`);
    assert.equal(uploads, 1);
  }
});

test("re-uploading the current image does not create a duplicate Cloudinary asset", async () => {
  const user = {
    _id: "user-123",
    profileImageUrl: "https://cloudinary.example/current.png",
    profileImageHash: imageSha256(validPng),
  };
  let uploads = 0;
  const controller = createImageManagementController({
    UserModel: modelFor(user),
    storage: { async uploadImage() { uploads += 1; } },
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadPersonalImage(
    { user: { _id: "user-123", role: "passenger" }, file: file() },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(uploads, 0);
  assert.equal(res.body.profileImageUrl, user.profileImageUrl);
});

test("rejects spoofed image contents and unverified Platform Owner photo changes", async () => {
  let uploads = 0;
  const controller = createImageManagementController({
    UserModel: modelFor({ _id: "owner", async save() {} }),
    storage: { async uploadImage() { uploads += 1; } },
    logger: { error() {} },
  });
  const spoofed = response();
  await controller.uploadPersonalImage(
    { user: { _id: "owner", role: "driver" }, file: file(Buffer.from("not an image")) },
    spoofed
  );
  assert.equal(spoofed.statusCode, 400);

  const unverifiedOwner = response();
  await controller.uploadPersonalImage(
    { user: { _id: "owner", role: "superAdmin", mfaEnabled: true }, mfaVerified: false, file: file() },
    unverifiedOwner
  );
  assert.equal(unverifiedOwner.statusCode, 403);
  assert.equal(uploads, 0);
});

test("Platform Owner photo changes remain available when optional MFA is disabled", async () => {
  const controller = createImageManagementController({
    UserModel: modelFor({ _id: "owner", async save() {} }),
    storage: {
      async uploadImage() {
        return { url: "https://cloudinary.example/owner.png", publicId: "owner-image" };
      },
    },
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadPersonalImage(
    {
      user: { _id: "owner", role: "superAdmin", mfaEnabled: false },
      mfaVerified: false,
      file: file(),
    },
    res
  );

  assert.equal(res.statusCode, 200);
});

test("JPG/JPEG, PNG, and WebP image signatures are accepted", async () => {
  const samples = [
    file(Buffer.from([0xff, 0xd8, 0xff, 0x00]), "image/jpeg"),
    file(validPng, "image/png"),
    file(Buffer.from("RIFFxxxxWEBPdata"), "image/webp"),
  ];
  for (const sample of samples) {
    const user = { _id: "user-123", async save() {} };
    const controller = createImageManagementController({
      UserModel: modelFor(user),
      storage: {
        async uploadImage() {
          return { url: "https://cloudinary.example/image", publicId: "image-id" };
        },
      },
      logger: { error() {} },
    });
    const res = response();
    await controller.uploadPersonalImage(
      { user: { _id: "user-123", role: "passenger" }, file: sample },
      res
    );
    assert.equal(res.statusCode, 200);
  }
});

test("organization sub-admins cannot upload or remove organization branding", async () => {
  let lookups = 0;
  let uploads = 0;
  const controller = createImageManagementController({
    OrganizationModel: {
      findById() {
        lookups += 1;
        return { select: async () => ({}) };
      },
    },
    storage: { async uploadImage() { uploads += 1; } },
    logger: { error() {} },
  });
  const req = {
    organizationId: "organization-1",
    organizationAdmin: { type: "sub" },
    user: { _id: "sub-admin", role: "organizationSubAdmin" },
    file: file(),
  };
  const uploadResponse = response();
  await controller.uploadOrganizationLogo(req, uploadResponse);
  const removeResponse = response();
  await controller.removeOrganizationLogo(req, removeResponse);

  assert.equal(uploadResponse.statusCode, 403);
  assert.equal(removeResponse.statusCode, 403);
  assert.equal(lookups, 0);
  assert.equal(uploads, 0);
});

test("organization Main Admin logo replacement saves before cleaning the old asset", async () => {
  const sequence = [];
  const organization = {
    _id: "organization-1",
    logoUrl: "https://cloudinary.example/old.png",
    logoPublicId: "avonex/organization-logos/organization-1/old",
    logoHash: "old-hash",
    async save() { sequence.push("save"); },
  };
  const controller = createImageManagementController({
    OrganizationModel: modelFor(organization),
    storage: {
      async uploadImage(input) {
        sequence.push("upload");
        assert.equal(input.folder, "avonex/organization-logos");
        return { url: "https://cloudinary.example/new.png", publicId: "avonex/organization-logos/organization-1/new" };
      },
      async deleteImage(publicId) { sequence.push(`delete:${publicId}`); },
    },
    idGenerator: () => "new",
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadOrganizationLogo({
    organizationId: "organization-1",
    organizationAdmin: { type: "main" },
    user: { _id: "main-admin", role: "organizationAdmin" },
    file: file(),
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(organization.logoUrl, "https://cloudinary.example/new.png");
  assert.deepEqual(sequence, [
    "upload",
    "save",
    "delete:avonex/organization-logos/organization-1/old",
  ]);
});

test("Main Admin organization logo removal updates its record before cleanup", async () => {
  const sequence = [];
  const organization = {
    _id: "organization-1",
    logoUrl: "https://cloudinary.example/logo.png",
    logoPublicId: "avonex/organization-logos/organization-1/logo",
    logoHash: "logo-hash",
    async save() { sequence.push("save"); },
  };
  const controller = createImageManagementController({
    OrganizationModel: modelFor(organization),
    storage: { async deleteImage(publicId) { sequence.push(`delete:${publicId}`); } },
    logger: { error() {} },
  });
  const res = response();

  await controller.removeOrganizationLogo({
    organizationId: "organization-1",
    organizationAdmin: { type: "main" },
    user: { _id: "main-admin", role: "organizationAdmin" },
    body: { publicId: "not-owned" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(organization.logoUrl, "");
  assert.deepEqual(sequence, [
    "save",
    "delete:avonex/organization-logos/organization-1/logo",
  ]);
});

test("missing Cloudinary configuration returns an explicit service-unavailable error", async () => {
  const controller = createImageManagementController({
    UserModel: modelFor({ _id: "user-123" }),
    storage: {
      async uploadImage() {
        const error = new Error("missing config");
        error.code = "CLOUDINARY_NOT_CONFIGURED";
        throw error;
      },
    },
    logger: { error() {} },
  });
  const res = response();

  await controller.uploadPersonalImage(
    { user: { _id: "user-123", role: "passenger" }, file: file() },
    res
  );

  assert.equal(res.statusCode, 503);
  assert.match(res.body.message, /not configured/);
});

test("multipart image parsing enforces allowed MIME types and the 5 MB limit", async (t) => {
  const app = express();
  app.post("/image", parseImageUpload, (req, res) =>
    res.status(200).json({ size: req.file.size })
  );
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const send = async (blob, filename) => {
    const body = new FormData();
    body.append("image", blob, filename);
    return fetch(`http://127.0.0.1:${address.port}/image`, {
      method: "POST",
      body,
    });
  };

  const supported = await send(new Blob([validPng], { type: "image/png" }), "photo.png");
  assert.equal(supported.status, 200);
  assert.equal((await supported.json()).size, validPng.length);

  const unsupported = await send(new Blob(["svg"], { type: "image/svg+xml" }), "photo.svg");
  assert.equal(unsupported.status, 415);

  const oversized = await send(
    new Blob([Buffer.alloc(5 * 1024 * 1024 + 1)], { type: "image/png" }),
    "large.png"
  );
  assert.equal(oversized.status, 413);
});
