export const calculateEstimatedEarnings = (bookings) =>
  bookings.reduce((total, booking) => {
    if (booking.status !== "confirmed" || booking.ride?.status !== "completed") {
      return total;
    }

    const bookingTotal = Number(booking.totalPrice);
    return Number.isFinite(bookingTotal) && bookingTotal >= 0
      ? total + bookingTotal
      : total;
  }, 0);
