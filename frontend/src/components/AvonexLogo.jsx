import { useEffect, useState } from "react";
import { useTheme } from "../context/ThemeContext";
import { DARK_LOGO_URL, LIGHT_LOGO_URL } from "../utils/branding";

const AvonexLogo = ({ className = "" }) => {
  const { resolvedTheme } = useTheme();
  const themeLogoUrl = resolvedTheme === "light" ? LIGHT_LOGO_URL : DARK_LOGO_URL;
  const [displayedLogoUrl, setDisplayedLogoUrl] = useState(themeLogoUrl);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    if (displayedLogoUrl === themeLogoUrl) return undefined;

    let active = true;
    const preloadedLogo = new Image();
    preloadedLogo.onload = () => {
      if (active) {
        setDisplayedLogoUrl(themeLogoUrl);
        setImageFailed(false);
      }
    };
    preloadedLogo.src = themeLogoUrl;

    return () => {
      active = false;
      preloadedLogo.onload = null;
    };
  }, [displayedLogoUrl, themeLogoUrl]);

  if (imageFailed) {
    return (
      <span
        className={`brand-logo-image ${className}`.trim()}
        role="img"
        aria-label="AVONEX logo"
      >
        AVONEX
      </span>
    );
  }

  return (
    <img
      className={`brand-logo-image ${className}`.trim()}
      src={displayedLogoUrl}
      alt="AVONEX logo"
      decoding="async"
      onError={() => setImageFailed(true)}
    />
  );
};

export default AvonexLogo;
