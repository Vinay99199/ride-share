import { useCallback, useEffect, useState } from "react";
import { organizationsApi } from "../api/organizations";
import { errorMessage } from "../api/client";
import {
  Button,
  EmptyState,
  Field,
  Notice,
  Panel,
  Spinner,
  Status,
} from "./UI";
import { OrganizationLogo } from "./VisualAssets";

const displayStatus = (status) => status === "active" ? "approved" : status;

const OrganizationMembershipPanel = () => {
  const [memberships, setMemberships] = useState([]);
  const [code, setCode] = useState("");
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadMemberships = useCallback(async () => {
    const result = await organizationsApi.myMembership();
    setMemberships(result.memberships || []);
  }, []);

  useEffect(() => {
    let active = true;
    organizationsApi.myMembership()
      .then((result) => {
        if (active) setMemberships(result.memberships || []);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const blocksRequest = memberships.some((item) =>
    ["pending", "active", "suspended"].includes(item.status)
  );

  const validateCode = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    setOrganization(null);
    try {
      const result = await organizationsApi.validateMembershipCode({ code });
      setOrganization(result.organization);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const submitRequest = async () => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await organizationsApi.requestMembership({ code });
      setSuccess(result.message);
      setOrganization(null);
      setCode("");
      await loadMemberships();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="My Organization">
      {error && <Notice>{error}</Notice>}
      {success && <Notice type="success">{success}</Notice>}
      {loading ? <Spinner label="Loading organization membership..." /> : (
        <>
          {memberships.length ? (
            <div className="organization-profile-list">
              {memberships.map((membership) => (
                <article className="organization-profile" key={membership._id}>
                  <div className="organization-profile-heading">
                    <OrganizationLogo
                      name={membership.organization?.name || "Organization"}
                      shortName={membership.organization?.shortName}
                      imageUrl={membership.organization?.logoUrl}
                    />
                    <strong>{membership.organization?.name || "Organization unavailable"}</strong>
                    <Status value={displayStatus(membership.status)} />
                  </div>
                  {membership.organization && (
                    <div className="profile-facts">
                      <div><span>Type</span><b>{membership.organization.type}</b></div>
                      <div><span>Location</span><b>{[membership.organization.city, membership.organization.state].filter(Boolean).join(", ") || "Not provided"}</b></div>
                      <div><span>Account type requested</span><b>{membership.requestedAccountType || "passenger"}</b></div>
                      <div><span>Request date</span><b>{membership.requestedAt ? new Date(membership.requestedAt).toLocaleDateString() : "—"}</b></div>
                      {membership.reviewedAt && <div><span>Decision date</span><b>{new Date(membership.reviewedAt).toLocaleDateString()}</b></div>}
                    </div>
                  )}
                  {membership.status === "pending" && <Notice type="info">Pending approval. The organization will notify you when your request is reviewed.</Notice>}
                  {membership.status === "rejected" && (
                    <Notice type="error">
                      Your request was rejected.{membership.rejectionReason ? ` Reason: ${membership.rejectionReason}` : ""}
                    </Notice>
                  )}
                  {membership.status === "suspended" && <Notice type="error">Your organization membership is suspended. Contact the organization administrator for help.</Notice>}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              illustration="campus"
              title="Not part of an organization yet"
              description="Organization membership is optional. Your account can use public AVONEX features without joining."
            />
          )}
          {!blocksRequest && (
            <div className="form-stack">
              <h3>Join an Organization</h3>
              <p className="field-note">Enter an Organization Membership Code shared by the organization. Membership starts only after its administrator approves your request.</p>
              <form className="form-stack" onSubmit={validateCode}>
                <Field
                  label="Organization Membership Code"
                  autoComplete="off"
                  required
                  maxLength={100}
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setOrganization(null);
                  }}
                />
                <Button type="submit" variant="outline" disabled={busy || code.trim().length < 12}>
                  {busy ? "Checking..." : "Validate code"}
                </Button>
              </form>
              {organization && (
                <div className="organization-profile">
                  <div className="organization-profile-heading">
                    <OrganizationLogo name={organization.name} shortName={organization.shortName} imageUrl={organization.logoUrl} />
                    <div>
                      <strong>{organization.name}</strong>
                      <p>{[organization.type, organization.city, organization.state].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                  {organization.description && <p>{organization.description}</p>}
                  <Button type="button" disabled={busy} onClick={submitRequest}>
                    {busy ? "Sending request..." : "Request to join"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Panel>
  );
};

export default OrganizationMembershipPanel;
