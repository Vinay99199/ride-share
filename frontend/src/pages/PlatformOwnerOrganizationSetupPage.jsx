import { useEffect, useState } from "react";
import { adminApi } from "../api/admin";
import { errorMessage } from "../api/client";
import {
  Button,
  Field,
  Notice,
  PageHeading,
  Panel,
  SelectField,
} from "../components/UI";

const initialForm = {
  organizationName: "",
  organizationType: "company",
  officialEmail: "",
  website: "",
  country: "",
  state: "",
  city: "",
  address: "",
  description: "",
  adminName: "",
  adminPhone: "",
  representativeEmail: "",
};

const PlatformOwnerOrganizationSetupPage = () => {
  const [form, setForm] = useState(initialForm);
  const [organizations, setOrganizations] = useState([]);
  const [organizationSearchText, setOrganizationSearchText] = useState("");
  const [organizationSearch, setOrganizationSearch] = useState("");
  const [organizationPage, setOrganizationPage] = useState(1);
  const [organizationTotalPages, setOrganizationTotalPages] = useState(1);
  const [selectedOrganization, setSelectedOrganization] = useState("");
  const [setup, setSetup] = useState(null);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    adminApi.organizations({
      page: organizationPage,
      limit: 100,
      ...(organizationSearch ? { search: organizationSearch } : {}),
    })
      .then((result) => {
        if (active) {
          setOrganizations(result.organizations || []);
          setOrganizationTotalPages(result.totalPages || 1);
        }
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError));
      });
    return () => { active = false; };
  }, [organizationPage, organizationSearch]);

  const searchOrganizations = (event) => {
    event.preventDefault();
    setSelectedOrganization("");
    setOrganizationPage(1);
    setOrganizationSearch(organizationSearchText.trim());
  };

  const startSetup = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await adminApi.startOrganizationSetup({
        ...form,
        ...(form.website.trim() ? { website: form.website.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(form.representativeEmail.trim()
          ? { representativeEmail: form.representativeEmail.trim() }
          : {}),
      });
      setSetup({ id: result.setupId, recipient: result.recipient, operation: "create" });
      setOtp("");
      setSuccess(result.message);
    } catch (requestError) {
      const setupId = requestError.response?.data?.setupId;
      if (setupId) {
        setSetup({ id: setupId, recipient: "the official organization email", operation: "create" });
      }
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const startReissue = async () => {
    if (!selectedOrganization) {
      setError("Select an organization before requesting a code reissue.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await adminApi.requestOrganizationCodeReissue(selectedOrganization);
      setSetup({
        id: result.setupId,
        recipient: result.recipient,
        operation: "reissue",
      });
      setOtp("");
      setSuccess(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const verifyEmail = async (event) => {
    event.preventDefault();
    if (!setup || !/^\d{6}$/.test(otp)) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await adminApi.verifyOrganizationSetupEmail(setup.id, { otp });
      setSuccess(result.message);
      setSetup(null);
      setOtp("");
      setForm(initialForm);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const resendOtp = async () => {
    if (!setup) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await adminApi.resendOrganizationSetupOtp(setup.id);
      setSuccess(result.message);
      setSetup((current) => ({ ...current, recipient: result.recipient }));
      setOtp("");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeading
        eyebrow="PLATFORM OWNER ONLY"
        title="Organization onboarding"
        description="Organization creation and code reissue require one-time verification of the official email address. The Organization Code is sent only to that verified address; every sign-in is completed with a single-use email OTP."
      />
      {error && <Notice>{error}</Notice>}
      {success && <Notice type="success">{success}</Notice>}

      <Panel title="Create an organization">
        <form className="form-stack" onSubmit={startSetup}>
          <div className="form-row">
            <Field label="Organization name" required maxLength={120} value={form.organizationName} onChange={(event) => setForm({ ...form, organizationName: event.target.value })} />
            <SelectField label="Organization type" required value={form.organizationType} onChange={(event) => setForm({ ...form, organizationType: event.target.value })}>
              <option value="company">Company</option>
              <option value="college">College</option>
              <option value="university">University</option>
              <option value="institute">Institute</option>
              <option value="school">School</option>
              <option value="government">Government</option>
              <option value="other">Other</option>
            </SelectField>
          </div>
          <div className="form-row">
            <Field label="Official organization login email" type="email" required autoComplete="email" value={form.officialEmail} onChange={(event) => setForm({ ...form, officialEmail: event.target.value })} hint="The verification code and Organization Code are sent only to this address. Main Admin sign-in uses a separate login OTP." />
          </div>
          <div className="form-row">
            <Field label="Main administrator name" required maxLength={120} value={form.adminName} onChange={(event) => setForm({ ...form, adminName: event.target.value })} />
            <Field label="Main administrator phone" type="tel" required value={form.adminPhone} onChange={(event) => setForm({ ...form, adminPhone: event.target.value })} />
          </div>
          <Field label="Representative email (optional)" type="email" value={form.representativeEmail} onChange={(event) => setForm({ ...form, representativeEmail: event.target.value })} hint="This address is retained as contact information only. No OTP or Organization Code is sent here." />
          <div className="form-row">
            <Field label="Country" required value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} />
            <Field label="State / region" required value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} />
            <Field label="City" required value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
          </div>
          <Field label="Address" required maxLength={500} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
          <Field label="Website (optional)" type="url" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} />
          <Field label="Description (optional)" as="textarea" maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          <Button type="submit" disabled={busy || Boolean(setup)}>
            {busy ? "Starting verification..." : "Send official-email verification code"}
          </Button>
        </form>
      </Panel>

      <Panel title="Reissue existing organization access">
        <p className="field-note">
          Reissue is the supported migration path for legacy accounts. Existing password records are preserved, but password login is disabled; the old code remains usable only for OTP login until the replacement code is verified and delivered.
        </p>
        <form className="admin-search-form" onSubmit={searchOrganizations}>
          <Field
            label="Search organizations"
            value={organizationSearchText}
            maxLength={100}
            onChange={(event) => setOrganizationSearchText(event.target.value)}
          />
          <Button type="submit" className="button-small">Search</Button>
        </form>
        <SelectField label="Organization" value={selectedOrganization} onChange={(event) => setSelectedOrganization(event.target.value)}>
          <option value="">Select an organization</option>
          {organizations.map((organization) => (
            <option key={organization._id} value={organization._id}>{organization.name}</option>
          ))}
        </SelectField>
        {organizationTotalPages > 1 && (
          <div className="admin-pagination">
            <Button
              type="button"
              variant="outline"
              className="button-small"
              disabled={organizationPage <= 1}
              onClick={() => {
                setSelectedOrganization("");
                setOrganizationPage((page) => page - 1);
              }}
            >
              Previous
            </Button>
            <span>Page {organizationPage} of {organizationTotalPages}</span>
            <Button
              type="button"
              variant="outline"
              className="button-small"
              disabled={organizationPage >= organizationTotalPages}
              onClick={() => {
                setSelectedOrganization("");
                setOrganizationPage((page) => page + 1);
              }}
            >
              Next
            </Button>
          </div>
        )}
        <Button type="button" variant="outline" disabled={busy || Boolean(setup)} onClick={startReissue}>
          Send reissue verification code
        </Button>
      </Panel>

      {setup && (
        <Panel title="Verify organization email">
          <Notice type="info">
            Enter the six-digit code sent to {setup.recipient}. Verification is required before the organization is created or its access code is rotated.
          </Notice>
          <form className="form-stack" onSubmit={verifyEmail}>
            <Field
              label="Email verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <Button type="submit" disabled={busy || otp.length !== 6}>
              {busy
                ? "Verifying..."
                : setup.operation === "create"
                  ? "Verify email and send Organization Code"
                  : "Verify email and reissue Organization Code"}
            </Button>
          </form>
          <button type="button" className="text-button centered" disabled={busy} onClick={resendOtp}>
            Resend verification code
          </button>
        </Panel>
      )}
    </div>
  );
};

export default PlatformOwnerOrganizationSetupPage;
