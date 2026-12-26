import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "react-i18next";
import AvonexLogo from "./AvonexLogo";
import { PhotoImage } from "./VisualAssets";
import { getFooterConfig } from "../utils/footerNavigation";
import { motion, useReducedMotion } from "motion/react";

const labelTranslationKeys = {
  Home: "common.ui.footer.home",
  "About AVONEX": "common.ui.pages.about",
  "Find Rides": "common.nav.findRides",
  Notifications: "common.nav.notifications",
  "Driver Dashboard": "common.nav.driverDashboard",
  "Passenger Dashboard": "common.nav.passengerDashboard",
  "Profile": "common.nav.profile",
  Settings: "common.nav.settings",
  "Help & Support": "common.nav.help",
  "Privacy Policy": "common.ui.pages.privacy",
  Organizations: "common.nav.organizations",
  "User Management": "common.nav.userManagement",
  "Audit Logs": "common.nav.auditLog",
};

const FooterLinkGroup = ({ title, links, t }) => (
  <nav className="footer-link-group" aria-label={title}>
    <h2 className="footer-link-group-heading">{title}</h2>
    <ul className="footer-link-list">
      {links.map(({ label, to }) => (
        <li key={`${label}-${to}`}>
          <Link to={to}>{labelTranslationKeys[label] ? t(labelTranslationKeys[label]) : label}</Link>
        </li>
      ))}
    </ul>
  </nav>
);

const Footer = ({
  variant = "auto",
  organizationNavigation = [],
}) => {
  const { t } = useTranslation();
  const { user, driverApplication } = useAuth();
  const reduceMotion = useReducedMotion();
  const { groups, homeTo, isPublic } = getFooterConfig({
    variant,
    user,
    driverApplication,
    organizationNavigation,
  });

  const backToTop = () => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  return (
    <motion.footer
      className={`avonex-footer ${isPublic ? "public-footer" : "role-footer"}`}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.04 }}
      transition={{ duration: reduceMotion ? 0 : 0.36, ease: [0.22, 1, 0.36, 1] }}
    >
      {isPublic && (
        <div className="footer-cta-wrap">
          <section className="footer-cta" aria-labelledby="footer-cta-title">
            <div className="footer-cta-copy">
              <span className="footer-eyebrow">{t("common.ui.footer.ctaEyebrow")}</span>
              <h2 id="footer-cta-title">{t("common.ui.footer.ctaTitle")}</h2>
              <p>{t("common.ui.footer.ctaDescription")}</p>
            </div>
            <PhotoImage
              kind="carpool"
              className="footer-cta-photo"
              sizes="(max-width: 760px) 72vw, 15vw"
              decorative
            />
            <Link className="footer-cta-button" to="/register">
              {t("common.ui.footer.getStarted")} <span aria-hidden="true">→</span>
            </Link>
          </section>
        </div>
      )}

      <div className={`footer-content ${isPublic ? "footer-content-public" : "footer-content-role"}`}>
        <section className="footer-brand" aria-label={t("common.ui.pages.about")}>
          <Link className="footer-brand-link" to={homeTo} aria-label={`${t("common.ui.footer.home")} AVONEX`}>
            <AvonexLogo />
          </Link>
          <strong className="footer-tagline">{t("common.ui.footer.tagline")}</strong>
          <p>{t("common.ui.footer.brandDescription")}</p>
        </section>

        <div className="footer-nav-columns">
          {groups.map(({ title, links }) => (
            <FooterLinkGroup key={title} title={title} links={links} t={t} />
          ))}
        </div>
      </div>

      <div className="footer-bottom">
        <div className="footer-bottom-inner">
          <p>© {new Date().getFullYear()} AVONEX. {t("common.ui.footer.allRightsReserved")}</p>
          <div className="footer-bottom-actions">
            <button type="button" onClick={backToTop}>
              {t("common.ui.footer.backToTop")} <span aria-hidden="true">↑</span>
            </button>
          </div>
        </div>
      </div>
    </motion.footer>
  );
};

export default Footer;
