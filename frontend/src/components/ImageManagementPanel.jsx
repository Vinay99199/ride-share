import { useEffect, useId, useState } from "react";
import { usersApi } from "../api/users";
import { organizationDashboardApi } from "../api/organizationDashboard";
import { errorMessage } from "../api/client";
import { Button, Notice } from "./UI";
import { OrganizationLogo, UserAvatar } from "./VisualAssets";

const maxImageSize = 5 * 1024 * 1024;
const acceptedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const ImageManagementPanel = ({
  kind = "profile",
  imageUrl = "",
  name = "",
  shortName = "",
  readOnly = false,
  onSaved,
  onRemoved,
}) => {
  const inputId = useId();
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState("success");
  const isOrganization = kind === "organization";
  const shownUrl = previewUrl || imageUrl;

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const selectImage = (event) => {
    const selected = event.target.files?.[0] || null;
    event.target.value = "";
    setError("");
    setNotice("");
    if (!selected) return;
    if (!acceptedImageTypes.has(selected.type)) {
      setError("Choose a JPG, JPEG, PNG, or WebP image.");
      return;
    }
    if (selected.size > maxImageSize) {
      setError("The image must be 5 MB or smaller.");
      return;
    }
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const clearPreview = () => {
    setFile(null);
    setPreviewUrl("");
    setProgress(0);
  };

  const saveImage = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    setProgress(0);
    try {
      const onUploadProgress = (event) => {
        if (event.total) setProgress(Math.round((event.loaded / event.total) * 100));
      };
      const result = isOrganization
        ? await organizationDashboardApi.uploadLogo(file, onUploadProgress)
        : await usersApi.uploadProfileImage(file, onUploadProgress);
      clearPreview();
      onSaved?.(isOrganization ? result.logoUrl : result.profileImageUrl);
      setNoticeType(result.cleanupWarning ? "warning" : "success");
      setNotice(result.message || (isOrganization ? "Organization logo updated." : "Profile photo updated."));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
      setProgress(0);
    }
  };

  const removeImage = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = isOrganization
        ? await organizationDashboardApi.removeLogo()
        : await usersApi.removeProfileImage();
      clearPreview();
      onRemoved?.();
      setNoticeType(result.cleanupWarning ? "warning" : "success");
      setNotice(result.message || (isOrganization ? "Organization logo removed." : "Profile photo removed."));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`image-management ${isOrganization ? "image-management-organization" : ""}`}>
      <div className="image-management-preview">
        {isOrganization ? (
          <OrganizationLogo imageUrl={shownUrl} name={name} shortName={shortName} className="image-management-logo" />
        ) : (
          <UserAvatar imageUrl={shownUrl} name={name} size="large" className="image-management-avatar" />
        )}
        <div className="image-management-copy">
          <strong>{isOrganization ? "Organization logo" : "Profile photo"}</strong>
          <span>
            {readOnly
              ? "Organization branding is managed by the Main Admin."
              : "JPG, PNG, or WebP · up to 5 MB"}
          </span>
        </div>
      </div>
      {error && <Notice type="error">{error}</Notice>}
      {notice && <Notice type={noticeType}>{notice}</Notice>}
      {previewUrl && (
        <Notice type="info">Preview your selected image before saving.</Notice>
      )}
      {!readOnly && (
        <div className="image-management-actions">
          <input
            id={inputId}
            className="image-management-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={selectImage}
            disabled={busy}
          />
          <label className="button button-outline" htmlFor={inputId}>
            {imageUrl ? "Change image" : "Upload image"}
          </label>
          {file && (
            <>
              <Button type="button" disabled={busy} onClick={saveImage}>
                {busy ? "Uploading..." : "Save image"}
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={clearPreview}>
                Cancel
              </Button>
            </>
          )}
          {imageUrl && !file && (
            <Button type="button" variant="outline" disabled={busy} onClick={removeImage}>
              {busy ? "Removing..." : "Remove"}
            </Button>
          )}
        </div>
      )}
      {busy && file && (
        <div className="image-upload-progress" role="status" aria-live="polite">
          <span>Uploading image{progress ? ` · ${progress}%` : "..."}</span>
          <progress max="100" value={progress} aria-label="Image upload progress" />
        </div>
      )}
    </div>
  );
};

export default ImageManagementPanel;
