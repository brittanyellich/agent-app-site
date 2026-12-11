// Bound decoded bytes before the OAuth SDK or editor parses a remote response.
export const publisherResponseLimit = 1024 * 1024;

export async function publisherFetch(input, init) {
  const response = await fetch(input, init);
  if (!response.body) return response;

  // Keep the original response so OAuth can inspect its URL, headers and status.
  const reader = response.clone().body.getReader();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return response;
      bytes += value.byteLength;
      if (bytes > publisherResponseLimit) {
        throw new Error("The sign-in or account service returned a response larger than 1 MB.");
      }
    }
  } catch (error) {
    // Cancel both branches of the cloned stream.
    void reader.cancel().catch(() => {});
    void response.body.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
