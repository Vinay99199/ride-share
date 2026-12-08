import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { platformOwnerIdentityApi } from "../api/platformOwnerIdentity";
import { errorMessage } from "../api/client";
import {
  Notice,
  PageHeading,
  Panel,
  Spinner,
  Status,
  formatDate,
} from "../components/UI";

const PlatformOwnerIdentityPage = () => {
  const [verification, setVerification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await platformOwnerIdentityApi.status();
      setVerification(result.verification);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="page">
      <PageHeading
        eyebrow="PLATFORM OWNER"
        title="My identity status"
        description="Identity decisions are handled in Platform Control. Platform Owners cannot review or approve their own identity submission."
      />
      {error && <Notice>{error}</Notice>}
      {loading ? <Spinner label="Loading Platform Owner identity status..." /> : (
        <Panel title="Your identity submission">
          {verification ? (
            <>
              <div className="admin-app-details">
                <div><span>STATUS</span><Status value={verification.status} /></div>
                <div><span>LEGAL NAME</span><b>{verification.legalName || "Not submitted"}</b></div>
                <div><span>DOCUMENT TYPE</span><b>{verification.documentType?.replaceAll("_", " ") || "Not submitted"}</b></div>
                <div><span>DOCUMENT NUMBER</span><b>{verification.documentLast4 ? `****${verification.documentLast4}` : "Not submitted"}</b></div>
                <div><span>SUBMITTED</span><b>{formatDate(verification.submittedAt)}</b></div>
                <div><span>REVIEWED</span><b>{formatDate(verification.reviewedAt)}</b></div>
              </div>
              {verification.status === "pending" && (
                <Notice type="info">
                  Your submission remains pending because self-review is not permitted. An independent verification process is required to resolve the Platform Owner record.
                </Notice>
              )}
              {verification.status === "verified" && (
                <Notice type="success">Your identity status is verified.</Notice>
              )}
              {verification.status === "rejected" && (
                <Notice type="error">Your identity submission was rejected. Contact AVONEX support for next steps.</Notice>
              )}
            </>
          ) : (
            <Notice type="info">No identity status is available.</Notice>
          )}
          <Link className="button button-outline" to="/platform-control/profile">
            Open owner profile
          </Link>
        </Panel>
      )}
      <p className="field-note">
        Identity review is separate from Driver Application approval and Organization Membership approval. Existing identity records and decisions are preserved.
      </p>
    </div>
  );
};

export default PlatformOwnerIdentityPage;
