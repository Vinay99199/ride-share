import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Field, Notice, PageHeading, Panel } from "../components/UI";
import { useAuth } from "../context/AuthContext";
import { authApi } from "../api/auth";
import { errorMessage } from "../api/client";
import ThemeSwitcher from "../components/ThemeSwitcher";
import { useTranslation } from "react-i18next";

const settings = [
  {
    title: "Security",
    items: [
      {
        to: "/settings/password",
        mark: "PW",
        title: "Change password",
        description: "Update your password with current-password verification.",
      },
    ],
  },
  {
    title: "Preferences and information",
    items: [
      {
        to: "/settings/language",
        mark: "EN",
        title: "Language",
        description: "",
      },
      {
        to: "/privacy",
        mark: "PR",
        title: "Privacy policy",
        description: "Read the current privacy-practices draft.",
        tag: "Draft",
      },
      {
        to: "/referrals",
        mark: "RF",
        title: "Refer & earn",
        description: "Referral codes and rewards are not available yet.",
        tag: "Unavailable",
      },
      {
        to: "/about",
        mark: "AV",
        title: "About AVONEX",
        description: "Learn about the community carpooling platform.",
      },
    ],
  },
  {
    title: "Help and account",
    items: [
      {
        to: "/contact",
        mark: "CT",
        title: "Contact us",
        description: "Check available support channels.",
        tag: "No channel configured",
      },
      {
        to: "/help",
        mark: "HP",
        title: "Help & support",
        description: "Guides and answers for passengers and drivers.",
      },
      {
        to: "/delete-account",
        mark: "DA",
        title: "Delete account",
        description: "Review account deletion availability and requirements.",
        tag: "Unavailable",
      },
    ],
  },
];

const SettingsOption = ({ item }) => {
  const { t } = useTranslation();
  const description = item.to === "/settings/language"
    ? t("settings.languageDescription")
    : item.description;

  return (
    <Link className="settings-option" to={item.to}>
      <span className="settings-option-mark" aria-hidden="true">{item.mark}</span>
      <span className="settings-option-copy">
        <strong>{item.title}</strong>
        <small>{description}</small>
      </span>
      {item.tag && <span className="settings-option-tag">{item.tag}</span>}
      <span className="settings-option-arrow" aria-hidden="true">→</span>
    </Link>
  );
};

const SettingsPage = () => {
  const { t } = useTranslation();
  const { logoutAll, user, updateUser } = useAuth();
  const navigate = useNavigate();
  const [sessionError, setSessionError] = useState("");
  const [sessionsWorking, setSessionsWorking] = useState(false);
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaPassword, setMfaPassword] = useState("");
  const [mfaError, setMfaError] = useState("");
  const [mfaNotice, setMfaNotice] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);

  const signOutAllDevices = async () => {
    if (!window.confirm("Sign out of AVONEX on all devices?")) return;
    setSessionsWorking(true);
    setSessionError("");
    try {
      await logoutAll();
      navigate("/login", { replace: true });
    } catch (error) {
      setSessionError(error.response?.data?.message || "Unable to revoke your other sessions. Please try again.");
    } finally {
      setSessionsWorking(false);
    }
  };

  const startMfaSetup = async () => {
    setMfaBusy(true);
    setMfaError("");
    setMfaNotice("");
    try {
      const result = await authApi.setupPlatformMfa();
      setMfaSecret(result.secret);
      setMfaCode("");
    } catch (error) {
      setMfaError(errorMessage(error));
    } finally {
      setMfaBusy(false);
    }
  };

  const enableMfa = async (event) => {
    event.preventDefault();
    setMfaBusy(true);
    setMfaError("");
    try {
      const result = await authApi.enablePlatformMfa({ code: mfaCode });
      setRecoveryCodes(result.recoveryCodes || []);
      updateUser({ ...user, mfaEnabled: true });
      setMfaSecret("");
      setMfaCode("");
      setMfaNotice("Two-factor authentication is enabled. Save these recovery codes now; they will not be shown again.");
    } catch (error) {
      setMfaError(errorMessage(error));
    } finally {
      setMfaBusy(false);
    }
  };

  const disableMfa = async (event) => {
    event.preventDefault();
    setMfaBusy(true);
    setMfaError("");
    setMfaNotice("");
    try {
      await authApi.disablePlatformMfa({
        currentPassword: mfaPassword,
        code: mfaCode,
      });
      updateUser({ ...user, mfaEnabled: false });
      setMfaPassword("");
      setMfaCode("");
      setRecoveryCodes([]);
      setMfaNotice("Two-factor authentication has been disabled.");
    } catch (error) {
      setMfaError(errorMessage(error));
    } finally {
      setMfaBusy(false);
    }
  };

  return (
  <div className="page settings-page">
    <PageHeading
      eyebrow={t("settings.account")}
      title={t("settings.settingsTitle")}
      description={t("settings.settingsDescription")}
    />
    {settings.map((group) => (
      <Panel className="settings-group" title={group.title} key={group.title}>
        <div className="settings-options">
          {group.items.map((item) => <SettingsOption key={item.to} item={item} />)}
        </div>
      </Panel>
    ))}
    <Panel title={t("settings.theme")} className="settings-appearance">
      <div className="settings-appearance-row">
        <div className="settings-appearance-copy">
          <strong>Choose your theme</strong>
          <p>Use Light or Dark mode, or follow your device preference.</p>
        </div>
        <ThemeSwitcher />
      </div>
    </Panel>
    <Panel title="Active sessions" className="settings-appearance">
      <div className="settings-appearance-row">
        <div className="settings-appearance-copy">
          <strong>Sign out from all devices</strong>
          <p>Revoke your current and other refresh sessions, then sign in again.</p>
        </div>
        <Button type="button" variant="ghost" disabled={sessionsWorking} onClick={signOutAllDevices}>
          {sessionsWorking ? "Revoking sessions..." : "Sign out everywhere"}
        </Button>
      </div>
      <Notice>{sessionError}</Notice>
    </Panel>
    {user?.role === "superAdmin" && (
      <Panel title="Two-factor authentication" className="settings-appearance">
        <p className="field-note">
          {user.mfaEnabled
            ? "Authenticator verification is required when signing in to Platform Control."
            : "Add an authenticator app as a second factor for Platform Control sign-in."}
        </p>
        <Notice>{mfaError}</Notice>
        <Notice type="info">{mfaNotice}</Notice>
        {!user.mfaEnabled && !mfaSecret && (
          <Button type="button" disabled={mfaBusy} onClick={startMfaSetup}>
            {mfaBusy ? "Preparing setup..." : "Set up authenticator"}
          </Button>
        )}
        {!user.mfaEnabled && mfaSecret && (
          <form className="form-stack" onSubmit={enableMfa}>
            <Notice type="info">
              Add this key to an authenticator app using manual setup: <strong>{mfaSecret}</strong>
            </Notice>
            <Field
              label="Authenticator code"
              autoComplete="one-time-code"
              required
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
            />
            <Button type="submit" disabled={mfaBusy}>
              {mfaBusy ? "Verifying..." : "Enable two-factor authentication"}
            </Button>
          </form>
        )}
        {user.mfaEnabled && (
          <form className="form-stack" onSubmit={disableMfa}>
            <Field
              label="Current password"
              type="password"
              autoComplete="current-password"
              required
              value={mfaPassword}
              onChange={(event) => setMfaPassword(event.target.value)}
            />
            <Field
              label="Authenticator code"
              autoComplete="one-time-code"
              required
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
            />
            <Button type="submit" variant="ghost" disabled={mfaBusy}>
              {mfaBusy ? "Verifying..." : "Disable two-factor authentication"}
            </Button>
          </form>
        )}
        {recoveryCodes.length > 0 && (
          <Notice type="info">
            Recovery codes (store them somewhere secure): {recoveryCodes.join(" · ")}
          </Notice>
        )}
      </Panel>
    )}
  </div>
  );
};

export default SettingsPage;
