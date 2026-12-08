export const createSingleFlightRefresh = (refresh) => {
  let pending;
  return () => {
    if (!pending) {
      pending = Promise.resolve()
        .then(refresh)
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };
};

export const retryAfterRefresh = async ({
  config,
  refresh,
  retry,
  onRefreshFailure,
  onRetryFailure,
}) => {
  if (config._avonexRetry) {
    throw new Error("The request has already been retried after session refresh");
  }
  try {
    await refresh();
  } catch (error) {
    onRefreshFailure?.(error);
    throw error;
  }
  config._avonexRetry = true;
  try {
    return await retry(config);
  } catch (error) {
    onRetryFailure?.(error);
    throw error;
  }
};
