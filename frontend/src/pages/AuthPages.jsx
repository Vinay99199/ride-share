import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { authApi } from "../api/auth";
import { errorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { Button, Field, Notice, PasswordField, SelectField } from "../components/UI";
import AvonexLogo from "../components/AvonexLogo";
import { PhotoImage } from "../components/VisualAssets";
import { useTranslation } from "react-i18next";
import LanguageSwitcher from "../components/LanguageSwitcher";
import { organizationsApi } from "../api/organizations";
import { organizationAdminsApi } from "../api/organizationAdmins";
import { getPasswordConfirmationError } from "../utils/passwordConfirmation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const AuthShell = ({
  eyebrow,
  title,
  caption,
  children,
  footnote,
  photo = "carpool",
  topControls,
}) => {
  const reduceMotion = useReducedMotion();
  return (
    <motion.main
      className="auth-page"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.3 }}
    >
      <div className="auth-story">
        <Link to="/login" className="brand brand-light">
          <AvonexLogo />
        </Link>
        <div className="auth-story-copy">
          <span className="eyebrow eyebrow-light">MOVE WITH YOUR COMMUNITY</span>
          <h1>Good journeys<br />are shared.</h1>
          <p>Find a seat, meet your people, and make every trip count.</p>
          <div className="auth-route-decoration"><i /><i /><i /></div>
        </div>
        {photo && (
          <PhotoImage
            kind={photo}
            className="auth-hero-photo"
            priority
            decorative
          />
        )}
        <span className="auth-story-foot">Designed for the journeys that bring us together.</span>
      </div>
      <section className={`auth-panel${topControls ? " auth-panel-with-controls" : ""}`}>
        <div className="auth-language-switcher">
          {topControls}
          <LanguageSwitcher compact />
        </div>
        <div className="auth-card">
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <p className="auth-caption">{caption}</p>
          {children}
          {footnote && <div className="auth-footnote">{footnote}</div>}
        </div>
      </section>
    </motion.main>
  );
};

export const LoginPage = () => {
  const { t } = useTranslation();
  const { login, logoutWarning, clearLogoutWarning, authNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [signInRole, setSignInRole] = useState(() =>
    searchParams.get("role") === "driver" ? "driver" : "passenger"
  );
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(form);
      navigate(location.state?.from || "/", { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow={t("auth.welcomeBack")}
      title={signInRole === "driver" ? "Driver Sign In" : "Passenger Sign In"}
      caption={signInRole === "driver"
        ? "Sign in to manage your driver account and shared rides."
        : "Your next shared journey is just around the corner."}
      footnote={<>{t("auth.newToCommunity")} <Link to="/register">Create Passenger or Driver Account</Link></>}
    >
      <div className="registration-mode-switch auth-role-switch" aria-label="Sign-in role">
        <button type="button" className={signInRole === "passenger" ? "active" : ""} aria-pressed={signInRole === "passenger"} onClick={() => setSignInRole("passenger")}>Passenger Sign In</button>
        <button type="button" className={signInRole === "driver" ? "active" : ""} aria-pressed={signInRole === "driver"} onClick={() => setSignInRole("driver")}>Driver Sign In</button>
      </div>
      <form className="form-stack" onSubmit={submit}>
        <Notice type="info" onClose={clearLogoutWarning}>{logoutWarning}</Notice>
        <Notice type="info">{authNotice}</Notice>
        <Notice>{error}</Notice>
        <Field
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          required
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
        />
        <Field
          label={t("auth.password")}
          type="password"
          autoComplete="current-password"
          required
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
        />
        <Button type="submit" disabled={busy}>
          {busy ? t("auth.signingIn") : `Sign in as ${signInRole}`} <span aria-hidden="true">→</span>
        </Button>
      </form>
    </AuthShell>
  );
};

export const PlatformControlPage = () => {
  const { installSession, logout, user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [challengeToken, setChallengeToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user?.role === "superAdmin") {
    return <Navigate to="/platform-control/analytics" replace />;
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (user) await logout();
      const result = challengeToken
        ? await authApi.verifyPlatformOwnerMfa({
            challengeToken,
            code: form.code || "",
          })
        : await authApi.platformOwnerLogin({
            email: form.email,
            password: form.password,
          });
      if (result.requiresTwoFactor) {
        setChallengeToken(result.challengeToken);
        setForm({ email: "", password: "", code: "" });
        return;
      }
      installSession(result);
      navigate("/platform-control/analytics", { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Private platform access"
      title="Platform Owner Sign In"
      caption="Sign in with your provisioned Super Admin account. Public registration is not available."
      footnote={<Link to="/login">Back to Passenger / Driver Sign In</Link>}
      photo={null}
    >
      <form className="form-stack" onSubmit={submit}>
        <Notice>{error}</Notice>
        {!challengeToken ? (
          <>
            <Field
              label="Admin email"
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
            <Field
              label="Password"
              type="password"
              autoComplete="current-password"
              required
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
            />
          </>
        ) : (
          <>
            <Notice type="info">Enter the 6-digit code from your authenticator app, or a one-time recovery code.</Notice>
            <Field
              label="Authenticator or recovery code"
              autoComplete="one-time-code"
              required
              value={form.code || ""}
              onChange={(event) => setForm({ ...form, code: event.target.value })}
            />
          </>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? "Verifying access..." : challengeToken ? "Verify and sign in" : "Sign in securely"} <span aria-hidden="true">→</span>
        </Button>
      </form>
    </AuthShell>
  );
};

export const RegisterPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [selectedRole, setSelectedRole] = useState(() => {
    const requestedRole = searchParams.get("role");
    return ["passenger", "driver"].includes(requestedRole) ? requestedRole : "";
  });
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
    legalName: "",
    documentType: "national_id",
    documentLast4: "",
    licenseNumber: "",
    vehicleNumber: "",
    vehicleType: "car",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const passwordConfirmationError = getPasswordConfirmationError(
    form.password,
    form.confirmPassword
  );
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (passwordConfirmationError) return;
    setBusy(true);
    try {
      const body = {
        role: selectedRole,
        name: form.name,
        email: form.email,
        phone: form.phone,
        password: form.password,
        identityVerification: {
          legalName: form.legalName,
          documentType: form.documentType,
          documentLast4: form.documentLast4,
        },
        ...(selectedRole === "driver"
          ? {
              licenseNumber: form.licenseNumber,
              vehicleNumber: form.vehicleNumber,
              vehicleType: form.vehicleType,
            }
          : {}),
      };
      const result = await authApi.register(body);
      navigate(`/verify-email?email=${encodeURIComponent(form.email)}`, {
        state: { message: result.message, role: selectedRole },
      });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="JOIN THE NETWORK"
      photo={!selectedRole
        ? "carpool"
        : selectedRole === "passenger"
          ? "passenger"
          : selectedRole === "driver"
            ? "driver"
            : "campusLife"}
      title={selectedRole ? "Create your account" : "Choose how you’ll use AVONEX"}
      caption={selectedRole
        ? "Your role and verification workflow are kept separate from account approval."
        : "Select the account type that best fits your community travel needs."}
      footnote={<>Already registered? <Link to="/login">Sign in</Link></>}
    >
      {!selectedRole ? (
        <div className="role-card-grid" aria-label="Select an account type">
          {[
            ["passenger", "Passenger", "Find and book shared rides in your community."],
            ["driver", "Driver", "Offer seats after your driver application is approved."],
          ].map(([role, title, description]) => (
            <button
              className="role-card"
              type="button"
              key={role}
              onClick={() => setSelectedRole(role)}
            >
              <span className="role-card-mark" aria-hidden="true">
                {role === "passenger" ? "P" : "D"}
              </span>
              <strong>{title}</strong>
              <span>{description}</span>
              <b aria-hidden="true">→</b>
            </button>
          ))}
          <p className="field-note">
            Admin and SuperAdmin access can only be assigned through an authorized, audited process.
          </p>
        </div>
      ) : (
      <form className="form-stack" onSubmit={submit}>
        <button className="text-button" type="button" onClick={() => setSelectedRole("")}>
          ← Choose a different account type
        </button>
        <span className="selected-role-label">
          {selectedRole === "driver" ? "Driver account" : "Passenger account"}
        </span>
        <Notice>{error}</Notice>
        <Field
          label="Full name"
          autoComplete="name"
          required
          maxLength={120}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <div className="form-row">
          <Field label="Email address" type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Field label="Phone number" type="tel" autoComplete="tel" required minLength={3} maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </div>
        <PasswordField
          label="Password"
          visible={passwordVisible}
          onToggleVisibility={() => setPasswordVisible((visible) => !visible)}
          autoComplete="new-password"
          required
          minLength={8}
          pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}"
          title="Use 8+ characters with uppercase, lowercase, a number, and one of @$!%*?&."
          hint="8+ characters, upper and lower case, a number and a symbol."
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
        />
        <PasswordField
          label="Confirm password"
          visibilityLabel="password confirmation"
          visible={confirmPasswordVisible}
          onToggleVisibility={() => setConfirmPasswordVisible((visible) => !visible)}
          autoComplete="new-password"
          required
          value={form.confirmPassword}
          onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })}
          error={passwordConfirmationError}
        />
        <Field label="Legal name for identity verification" required minLength={2} maxLength={120} value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} />
        <div className="form-row">
          <SelectField label="Identity document type" required value={form.documentType} onChange={(e) => setForm({ ...form, documentType: e.target.value })}>
            <option value="passport">Passport</option>
            <option value="national_id">National ID</option>
            <option value="driver_license">Driving licence</option>
          </SelectField>
          <Field label="Last four characters only" required minLength={4} maxLength={4} pattern="[A-Za-z0-9]{4}" value={form.documentLast4} onChange={(e) => setForm({ ...form, documentLast4: e.target.value })} />
        </div>
        <Notice type="info">
          Any valid email address is welcome. You can optionally request organization membership later with an Organization Membership Code. Do not submit a full ID number or document image.
        </Notice>
        {selectedRole === "driver" && (
          <>
            <Field label="Driving licence number" required minLength={2} maxLength={120} autoComplete="off" value={form.licenseNumber} onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })} />
            <div className="form-row">
              <Field label="Vehicle registration number" required minLength={2} maxLength={30} value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })} />
              <SelectField label="Vehicle type" required value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}>
                <option value="car">Car</option>
                <option value="bike">Bike</option>
              </SelectField>
            </div>
            <Notice type="info">Your driver application starts as pending. Ride-management access is enabled only after approval.</Notice>
          </>
        )}
        <Button
          type="submit"
          disabled={busy}
        >
          {busy ? "Creating account..." : "Create account"} <span aria-hidden="true">→</span>
        </Button>
      </form>
      )}
    </AuthShell>
  );
};

const OrganizationModePage = () => (
    <AuthShell
      eyebrow="ORGANIZATION MODE"
      photo="campusLife"
      title="Organization access"
      caption="Sign in to your approved organization account or register your organization for AVONEX review."
      footnote={<Link to="/login">← Back to Passenger/Driver Login</Link>}
    >
      <div className="role-card-grid" aria-label="Organization options">
        <Link className="role-card" to="/organization/login">
          <AvonexLogo className="role-card-brand-logo" />
          <strong>Organization Sign In</strong>
          <span>Use your Organization Code and verified official email to receive a login OTP.</span>
          <b aria-hidden="true">→</b>
        </Link>
        <Link className="role-card" to="/organizations/add">
          <span className="role-card-mark" aria-hidden="true">+</span>
          <strong>Register Your Organization</strong>
          <span>Submit your organization details and documents for Super Admin review.</span>
          <b aria-hidden="true">→</b>
        </Link>
      </div>
    </AuthShell>
);

const OrganizationRequestPage = () => {
  const [form, setForm] = useState({
    organizationName: "", organizationType: "company", website: "",
    logoUrl: "", verificationDocuments: "",
    contactEmail: "", contactPhone: "", country: "India", state: "", city: "",
    address: "", description: "", representativeName: "", designation: "",
    representativeEmail: "", representativePhone: "", approximateMembers: "",
    reasonForJoining: "", additionalInformation: "", password: "", confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [lookupReferenceId, setLookupReferenceId] = useState("");
  const [statusEmail, setStatusEmail] = useState("");
  const [applicationStatus, setApplicationStatus] = useState(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const setField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const passwordStrength = [
    form.password.length >= 8,
    /[A-Z]/.test(form.password),
    /[a-z]/.test(form.password),
    /\d/.test(form.password),
    /[@$!%*?&]/.test(form.password),
  ].filter(Boolean).length;

  const checkStatus = async (event) => {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await organizationsApi.applicationStatus({
        referenceId,
        email: statusEmail,
      });
      setApplicationStatus(result.application);
      setCopied(false);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const copyOrganizationCode = async () => {
    try {
      await navigator.clipboard.writeText(applicationStatus.organizationCode);
      setCopied(true);
    } catch {
      setError("Could not copy the organization code. Select and copy it manually.");
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (form.password !== form.confirmPassword) {
      setError("Password and confirm password must match.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await organizationsApi.submitApplication({
        ...form,
        approximateMembers: form.approximateMembers ? Number(form.approximateMembers) : undefined,
        verificationDocuments: form.verificationDocuments
          .split(/\n|,/)
          .map((document) => document.trim())
          .filter(Boolean),
      });
      setReferenceId(result.referenceId);
      setLookupReferenceId(result.referenceId);
      setStatusEmail(form.contactEmail);
      setSuccess(result.message);
      try {
        const statusResult = await organizationsApi.applicationStatus({
          referenceId: result.referenceId,
          email: form.contactEmail,
        });
        setApplicationStatus(statusResult.application);
      } catch {
        setApplicationStatus(null);
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="PARTNER WITH AVONEX"
      title="Add Your Organization"
      caption="Submit a secure application for AVONEX Super Admin review."
      photo="campusLife"
      footnote={<><Link to="/organization">← Back to Organization Mode</Link> · <Link to="/login">Passenger/Driver Login</Link></>}
    >
      {success ? (
        <div className="form-stack">
          <Notice type="success">{success}</Notice>
          <Notice type="info">Application reference: <b>{referenceId}</b></Notice>
          <form className="form-stack" onSubmit={checkStatus}>
            <Field
              label="Contact or representative email"
              type="email"
              required
              value={statusEmail}
              onChange={(event) => setStatusEmail(event.target.value)}
              hint="Use the same email address you entered in your application."
            />
            <Button type="submit" disabled={busy}>
              {busy ? "Checking..." : "Refresh application status"}
            </Button>
          </form>
          {applicationStatus && (
            <div className="form-stack">
              <Notice type={applicationStatus.status === "rejected" ? "error" : "info"}>
                Application status: <b>{applicationStatus.status.replaceAll("_", " ")}</b>
                {applicationStatus.rejectionReason && ` — ${applicationStatus.rejectionReason}`}
              </Notice>
              {applicationStatus.organizationCode && (
                <div className="form-stack">
                  <Notice type="success">
                    Your organization is approved. Keep this code private; sign in using it and the password chosen during registration.
                  </Notice>
                  <div className="organization-code-card">
                    <strong>Organization Code</strong>
                    <code>{applicationStatus.organizationCode}</code>
                    <Button type="button" className="button-small" onClick={copyOrganizationCode}>
                      {copied ? "Copied" : "Copy code"}
                    </Button>
                  </div>
                  <Link className="button" to="/organization/login">Organization sign in</Link>
                </div>
              )}
            </div>
          )}
          <Link className="button" to="/login">Return to login</Link>
        </div>
      ) : (
        <>
          <form className="form-stack" onSubmit={submit}>
            <Notice>{error}</Notice>
            <Field label="Official organization name" required maxLength={120} value={form.organizationName} onChange={(event) => setField("organizationName", event.target.value)} />
          <SelectField label="Organization type" required value={form.organizationType} onChange={(event) => setField("organizationType", event.target.value)}>
            <option value="college">College</option><option value="university">University</option><option value="school">School</option>
            <option value="company">Corporate Company</option><option value="it_company">IT Company</option><option value="startup">Startup</option>
            <option value="government">Government Organization</option><option value="private_institution">Private Institution</option>
            <option value="educational_institution">Educational Institution</option><option value="institution">Institution</option><option value="other">Other</option>
          </SelectField>
          <div className="form-row">
            <Field label="Official website" type="url" required value={form.website} onChange={(event) => setField("website", event.target.value)} />
          </div>
          <Field label="Organization logo URL" type="url" required value={form.logoUrl} onChange={(event) => setField("logoUrl", event.target.value)} />
          <Field
            label="Verification document URLs"
            as="textarea"
            required
            maxLength={4000}
            value={form.verificationDocuments}
            onChange={(event) => setField("verificationDocuments", event.target.value)}
            hint="Enter one HTTP/HTTPS document URL per line."
          />
          <div className="form-row">
            <Field label="Organization contact email" type="email" required value={form.contactEmail} onChange={(event) => setField("contactEmail", event.target.value)} hint="A valid personal or organization mailbox is accepted, including Gmail." />
            <Field label="Contact phone" type="tel" required value={form.contactPhone} onChange={(event) => setField("contactPhone", event.target.value)} />
          </div>
          <div className="form-row">
            <Field label="Country" required value={form.country} onChange={(event) => setField("country", event.target.value)} />
            <Field label="State" required value={form.state} onChange={(event) => setField("state", event.target.value)} />
            <Field label="City" required value={form.city} onChange={(event) => setField("city", event.target.value)} />
          </div>
          <Field label="Complete address" required maxLength={500} value={form.address} onChange={(event) => setField("address", event.target.value)} />
          <Field label="Organization description" as="textarea" required maxLength={1000} value={form.description} onChange={(event) => setField("description", event.target.value)} />
          <div className="form-row">
            <Field label="Representative full name" required value={form.representativeName} onChange={(event) => setField("representativeName", event.target.value)} />
            <Field label="Designation" required value={form.designation} onChange={(event) => setField("designation", event.target.value)} />
          </div>
          <div className="form-row">
            <Field label="Representative email" type="email" required value={form.representativeEmail} onChange={(event) => setField("representativeEmail", event.target.value)} hint="A valid personal or organization mailbox is accepted, including Gmail. This may differ from the contact email." />
            <Field label="Representative phone" type="tel" required value={form.representativePhone} onChange={(event) => setField("representativePhone", event.target.value)} />
          </div>
          <Field label="Approximate number of members" type="number" required min="1" max="100000000" value={form.approximateMembers} onChange={(event) => setField("approximateMembers", event.target.value)} />
          <Field label="Reason for joining" as="textarea" required maxLength={2000} value={form.reasonForJoining} onChange={(event) => setField("reasonForJoining", event.target.value)} />
          <Field label="Additional information" as="textarea" required maxLength={2000} value={form.additionalInformation} onChange={(event) => setField("additionalInformation", event.target.value)} />
          <label className="field">
            <span>Organization password</span>
            <span className="password-input-wrap">
              <input type={passwordVisible ? "text" : "password"} autoComplete="off" required value={form.password} onChange={(event) => setField("password", event.target.value)} />
              <button className="password-visibility-toggle" type="button" aria-label={`${passwordVisible ? "Hide" : "Show"} organization password`} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((visible) => !visible)}>{passwordVisible ? "Hide" : "Show"}</button>
            </span>
            <small>At least 8 characters with uppercase, lowercase, a number, and one of @$!%*?&. This is the password used with your organization code.</small>
            <span className="password-strength" role="meter" aria-label="Password strength" aria-valuemin="0" aria-valuemax="5" aria-valuenow={passwordStrength}>
              <span style={{ width: `${passwordStrength * 20}%` }} />
            </span>
            <small role="status">Password strength: {passwordStrength < 3 ? "Weak" : passwordStrength < 5 ? "Moderate" : "Strong"}</small>
          </label>
          <label className="field">
            <span>Confirm password</span>
            <span className="password-input-wrap">
              <input type={confirmPasswordVisible ? "text" : "password"} autoComplete="off" required value={form.confirmPassword} onChange={(event) => setField("confirmPassword", event.target.value)} />
              <button className="password-visibility-toggle" type="button" aria-label={`${confirmPasswordVisible ? "Hide" : "Show"} password confirmation`} aria-pressed={confirmPasswordVisible} onClick={() => setConfirmPasswordVisible((visible) => !visible)}>{confirmPasswordVisible ? "Hide" : "Show"}</button>
            </span>
          </label>
            <Button type="submit" disabled={busy}>{busy ? "Submitting..." : "Submit organization request"} <span aria-hidden="true">→</span></Button>
          </form>
          <details className="organization-status-checker">
            <summary>Already applied? Check your application status</summary>
            <form
              className="form-stack"
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError("");
                try {
                  const result = await organizationsApi.applicationStatus({
                    referenceId: lookupReferenceId,
                    email: statusEmail,
                  });
                  setApplicationStatus(result.application);
                  setReferenceId(lookupReferenceId);
                  setCopied(false);
                } catch (requestError) {
                  setError(errorMessage(requestError));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Notice>{error}</Notice>
              <Field label="Application reference" required value={lookupReferenceId} onChange={(event) => setLookupReferenceId(event.target.value.toUpperCase())} />
              <Field label="Contact or representative email" type="email" required value={statusEmail} onChange={(event) => setStatusEmail(event.target.value)} />
              <Button type="submit" disabled={busy}>{busy ? "Checking..." : "Check status"}</Button>
              {applicationStatus && (
                <div className="form-stack">
                  <Notice type={applicationStatus.status === "rejected" ? "error" : "info"}>
                    Application status: <b>{applicationStatus.status.replaceAll("_", " ")}</b>
                    {applicationStatus.rejectionReason && ` — ${applicationStatus.rejectionReason}`}
                  </Notice>
                  {applicationStatus.organizationCode && (
                    <>
                      <div className="organization-code-card">
                        <strong>Organization Code</strong>
                        <code>{applicationStatus.organizationCode}</code>
                        <Button type="button" className="button-small" onClick={copyOrganizationCode}>
                          {copied ? "Copied" : "Copy code"}
                        </Button>
                      </div>
                      <Link className="button" to="/organization/login">Organization sign in</Link>
                    </>
                  )}
                </div>
              )}
            </form>
          </details>
        </>
      )}
    </AuthShell>
  );
};

export const OrganizationActivationPage = () => {
  const navigate = useNavigate();
  const [validated, setValidated] = useState(null);
  const [form, setForm] = useState({ code: "", email: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const validate = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await organizationsApi.validateActivation({ code: form.code, email: form.email });
      setValidated(result);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const activate = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await organizationsApi.activate(form);
      navigate("/organization-access", { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell eyebrow="SECURE ACTIVATION" title="Activate Your Organization Account" caption="Legacy activation for existing organizations. New organizations choose their password during registration." photo="campusLife">
      <form className="form-stack" onSubmit={validated ? activate : validate}>
        <Notice>{error}</Notice>
        {validated && (
          <Notice type="success">
            <b>{validated.organization.name}</b> detected. This is a legacy activation flow; the existing Organization Code is never displayed by AVONEX.
          </Notice>
        )}
        <Field label="Official email address" type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <Field label="Organization activation code" required value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} />
        {validated && (
          <>
            <Field label="Password" type="password" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
            <Field label="Confirm password" type="password" required value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} />
          </>
        )}
        <Button type="submit" disabled={busy}>{busy ? "Processing..." : validated ? "Activate organization account" : "Validate activation code"}</Button>
      </form>
    </AuthShell>
  );
};

export const OrganizationLoginPage = () => {
  const { loginOrganization } = useAuth();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [form, setForm] = useState({ organizationCode: "", email: "" });
  const [challengeId, setChallengeId] = useState("");
  const [otp, setOtp] = useState("");
  const [resendCountdown, setResendCountdown] = useState(0);
  const [step, setStep] = useState("credentials");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (resendCountdown <= 0) return undefined;
    const timer = window.setTimeout(
      () => setResendCountdown((seconds) => Math.max(0, seconds - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [resendCountdown]);

  const requestOtp = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await organizationsApi.login({
        organizationCode: form.organizationCode.trim(),
        email: form.email.trim(),
      });
      setChallengeId(result.challengeId);
      setOtp("");
      setResendCountdown(60);
      setNotice(result.message);
      setStep("otp");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await loginOrganization({ challengeId, otp });
      if (result.user.role !== "organizationAdmin") {
        setError("This login is for active organization Main Admin accounts.");
        return;
      }
      navigate("/organization/dashboard/overview", { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const resendOtp = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await organizationsApi.resendLoginOtp({ challengeId });
      setResendCountdown(60);
      setOtp("");
      setNotice("If the sign-in request is still valid, a new OTP has been sent to the verified official email.");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="ORGANIZATION ADMIN ACCESS"
      title="Organization Sign In"
      caption={step === "credentials"
        ? "Enter your Organization Code and verified official email. We will email a single-use login OTP."
        : "Enter the six-digit OTP sent to the verified official organization email."}
      footnote={<Link to="/login">Passenger / Driver sign in</Link>}
    >
      <AnimatePresence mode="wait" initial={false}>
        {step === "credentials" ? (
          <motion.form
            key="organization-credentials"
            className="form-stack"
            onSubmit={requestOtp}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Notice>{error || notice}</Notice>
            <Field label="AVONEX Organization Code" autoComplete="username" required maxLength={128} value={form.organizationCode} onChange={(event) => setForm({ ...form, organizationCode: event.target.value })} />
            <Field label="Official Organization Email" type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            <Button type="submit" disabled={busy}>
              {busy ? "Sending OTP..." : "Send OTP"}
            </Button>
          </motion.form>
        ) : (
          <motion.form
            key="organization-otp"
            className="form-stack"
            onSubmit={verifyOtp}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Notice>{error || notice}</Notice>
            <Field
              label="Six-digit Email OTP"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <Button type="submit" disabled={busy || otp.length !== 6}>
              {busy ? "Verifying OTP..." : "Verify OTP and Sign In"}
            </Button>
            <Button type="button" variant="outline" disabled={busy || resendCountdown > 0} onClick={resendOtp}>
              {resendCountdown > 0 ? `Resend OTP in ${resendCountdown}s` : "Resend OTP"}
            </Button>
            <button
              type="button"
              className="text-button centered"
              disabled={busy}
              onClick={() => {
                setStep("credentials");
                setChallengeId("");
                setOtp("");
                setError("");
                setNotice("");
              }}
            >
              Use different organization details
            </button>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthShell>
  );
};

export const SubAdminInvitationPage = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    token: params.get("token") || "",
    email: params.get("email") || "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const accept = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await organizationAdminsApi.acceptInvitation(form.token, {
        email: form.email,
        password: form.password,
        confirmPassword: form.confirmPassword,
      });
      setNotice(result.message);
      window.setTimeout(() => navigate("/organization/login", { replace: true }), 900);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await organizationAdminsApi.rejectInvitation(form.token, { email: form.email });
      setNotice(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="ORGANIZATION INVITATION"
      title="Accept Sub-Admin invitation"
      caption="Create or activate your organization administrator account securely."
      photo="campusLife"
    >
      <form className="form-stack" onSubmit={accept}>
        <Notice>{error}</Notice>
        <Notice type="success">{notice}</Notice>
        <Field label="Invitation code" required value={form.token} onChange={(event) => setForm({ ...form, token: event.target.value })} />
        <Field label="Invited official email" type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        <Field label="Password" type="password" autoComplete="new-password" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
        <Field label="Confirm password" type="password" autoComplete="new-password" required value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} />
        <Button type="submit" disabled={busy}>Accept invitation</Button>
        <button className="text-button centered" type="button" disabled={busy} onClick={reject}>Reject invitation</button>
      </form>
    </AuthShell>
  );
};

export const VerifyEmailPage = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState(params.get("email") || "");
  const [otp, setOtp] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const verify = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await authApi.verifyEmail({ email, otp });
      setNotice(result.message);
      window.setTimeout(
        () => navigate("/login", { replace: true }),
        900
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await authApi.resendOtp({ email });
      setNotice(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="ONE LAST STEP"
      title="Verify your email"
      caption="Enter the six-digit code sent to your inbox. It expires after ten minutes."
      footnote={<>Already verified? <Link to="/login">Sign in</Link></>}
      photo={null}
    >
      <form className="form-stack" onSubmit={verify}>
        <Notice>{error}</Notice>
        <Notice type="success">{notice}</Notice>
        <Field label="Email address" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Email verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          required
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
        />
        <Button type="submit" disabled={busy || otp.length !== 6}>
          {busy ? "Verifying..." : "Verify email"}
        </Button>
        <button className="text-button centered" type="button" disabled={busy || !email} onClick={resend}>
          Resend code
        </button>
      </form>
    </AuthShell>
  );
};
