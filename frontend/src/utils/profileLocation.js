export const getProfileHomeLocation = (user) => {
  const coordinates = user?.homeLocation?.coordinates;
  if (
    !Array.isArray(coordinates) ||
    coordinates.length !== 2 ||
    !coordinates.every(Number.isFinite) ||
    coordinates[0] < -180 ||
    coordinates[0] > 180 ||
    coordinates[1] < -90 ||
    coordinates[1] > 90
  ) {
    return null;
  }

  const name = user.homeLocationName || "";
  const address = user.homeAddress || "";
  if (!name && !address) return null;
  return { coordinates, name, address };
};
