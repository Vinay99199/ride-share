import { useEffect, useState } from "react";
import mobilityHero from "../assets/illustrations/mobility-hero.svg";
import emptyRides from "../assets/illustrations/empty-rides.svg";
import emptyBookings from "../assets/illustrations/empty-bookings.svg";
import emptyNotifications from "../assets/illustrations/empty-notifications.svg";
import campus from "../assets/illustrations/campus.svg";
import verification from "../assets/illustrations/verification.svg";
import car from "../assets/vehicles/car.svg";
import bike from "../assets/vehicles/bike.svg";
import passengerPhoto from "../assets/photography/passenger-city.webp";
import passengerJourneyPhoto from "../assets/photography/passenger-roadtrip.webp";
import driverPhoto from "../assets/photography/driver-commute.webp";
import campusPhoto from "../assets/photography/campus-community.webp";
import campusLifePhoto from "../assets/photography/campus-life.webp";

const pexelsUrl = (id, width) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${width}`;

const pexelsPhoto = (id, alt) => ({
  src: pexelsUrl(id, 1200),
  srcSet: [480, 768, 1200, 1600]
    .map((width) => `${pexelsUrl(id, width)} ${width}w`)
    .join(", "),
  sizes: "(max-width: 760px) 100vw, (max-width: 1200px) 60vw, 50vw",
  width: 1200,
  height: 800,
  alt,
});

const illustrations = {
  mobility: { src: mobilityHero, alt: "A shared car journey through a connected city" },
  rides: { src: emptyRides, alt: "A car between two route points" },
  bookings: { src: emptyBookings, alt: "A ride booking with a pickup and destination" },
  notifications: { src: emptyNotifications, alt: "A notification bell" },
  campus: { src: campus, alt: "A university campus building" },
  verification: { src: verification, alt: "A verified identity document" },
};

const photographs = {
  carpool: pexelsPhoto(
    4606345,
    "A driver and passenger sharing a city car journey",
  ),
  landingHero: pexelsPhoto(
    3753039,
    "Friends sharing a convertible during a sunset road trip",
  ),
  employeeCommute: pexelsPhoto(
    8554428,
    "Two professionals commuting together through a city transit station",
  ),
  officeBuilding: pexelsPhoto(
    358549,
    "Modern office buildings in a city center",
  ),
  passenger: {
    src: passengerPhoto,
    alt: "Friends travelling together in a car",
    width: 1200,
    height: 800,
  },
  passengerJourney: {
    src: passengerJourneyPhoto,
    alt: "Passengers sharing a road trip",
    width: 1200,
    height: 800,
  },
  driver: {
    src: driverPhoto,
    alt: "A professional driver at the wheel",
    width: 1200,
    height: 800,
  },
  campus: {
    src: campusPhoto,
    alt: "Students walking together on a campus",
    width: 1200,
    height: 800,
  },
  campusLife: {
    src: campusLifePhoto,
    alt: "Students walking outside a university building",
    width: 1200,
    height: 800,
  },
};

const initialsFrom = (value) =>
  String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "A";

const imageAvailability = new Map();

const imageLoadFor = (url) => {
  let entry = imageAvailability.get(url);
  if (entry) return entry;
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  }).then((available) => {
    imageAvailability.set(url, {
      status: available ? "available" : "unavailable",
      promise: Promise.resolve(available),
    });
    return available;
  });
  entry = { status: "loading", promise };
  imageAvailability.set(url, entry);
  return entry;
};

const useImageAvailability = (url) => {
  const [availableUrl, setAvailableUrl] = useState("");
  useEffect(() => {
    if (!url) {
      setAvailableUrl("");
      return undefined;
    }
    const entry = imageLoadFor(url);
    if (entry.status === "available") {
      setAvailableUrl(url);
      return undefined;
    }
    if (entry.status === "unavailable") {
      setAvailableUrl("");
      return undefined;
    }
    let active = true;
    entry.promise.then((available) => {
      if (active) setAvailableUrl(available ? url : "");
    });
    return () => {
      active = false;
    };
  }, [url]);
  const markUnavailable = () => {
    if (!url) return;
    imageAvailability.set(url, {
      status: "unavailable",
      promise: Promise.resolve(false),
    });
    setAvailableUrl("");
  };
  return [availableUrl === url && Boolean(url), markUnavailable];
};

export const Illustration = ({
  kind = "mobility",
  alt,
  className = "",
  priority = false,
  decorative = false,
}) => {
  const illustration = illustrations[kind] || illustrations.mobility;
  return (
    <img
      className={`avonex-illustration ${className}`.trim()}
      src={illustration.src}
      alt={decorative ? "" : alt || illustration.alt}
      aria-hidden={decorative ? "true" : undefined}
      loading={priority ? "eager" : "lazy"}
      fetchpriority={priority ? "high" : "auto"}
      decoding="async"
    />
  );
};

export const PhotoImage = ({
  kind = "carpool",
  alt,
  className = "",
  priority = false,
  decorative = false,
  sizes,
}) => {
  const [failedKind, setFailedKind] = useState("");
  const photograph = photographs[kind] || photographs.carpool;
  const failed = failedKind === kind;

  if (failed) {
    return (
      <span
        className={`avonex-photo photo-fallback ${className}`.trim()}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : alt || photograph.alt}
        aria-hidden={decorative ? "true" : undefined}
        style={{ aspectRatio: `${photograph.width || 3} / ${photograph.height || 2}` }}
      />
    );
  }

  return (
    <img
      className={`avonex-photo ${className}`.trim()}
      src={photograph.src}
      srcSet={photograph.srcSet}
      sizes={sizes || photograph.sizes}
      width={photograph.width}
      height={photograph.height}
      alt={decorative ? "" : alt || photograph.alt}
      aria-hidden={decorative ? "true" : undefined}
      loading={priority ? "eager" : "lazy"}
      fetchpriority={priority ? "high" : "auto"}
      decoding="async"
      onError={() => setFailedKind(kind)}
    />
  );
};

export const UserAvatar = ({ name, imageUrl = "", className = "", size = "" }) => {
  const [showImage, markUnavailable] = useImageAvailability(imageUrl);
  return (
    <span
      className={`avatar ${size ? `avatar-${size}` : ""} ${className}`.trim()}
      role="img"
      aria-label={`${name || "Community member"} avatar`}
    >
      {showImage ? (
        <img
          src={imageUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          onError={markUnavailable}
        />
      ) : initialsFrom(name)}
    </span>
  );
};

export const OrganizationLogo = ({
  name,
  shortName,
  imageUrl = "",
  className = "",
}) => {
  const [showImage, markUnavailable] = useImageAvailability(imageUrl);
  const initials = shortName
    ? shortName.trim().slice(0, 3).toUpperCase()
    : initialsFrom(name);
  return (
    <span
      className={`organization-logo ${className}`.trim()}
      role="img"
      aria-label={`${name || "Organization"} logo`}
      title={name || "Organization"}
    >
      {showImage ? (
        <img
          src={imageUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          onError={markUnavailable}
        />
      ) : initials}
    </span>
  );
};

export const VehicleVisual = ({ type = "car", className = "" }) => {
  const isBike = type === "bike";
  return (
    <img
      className={`vehicle-visual ${className}`.trim()}
      src={isBike ? bike : car}
      alt={isBike ? "Motorbike" : "Car"}
      loading="lazy"
      decoding="async"
    />
  );
};
