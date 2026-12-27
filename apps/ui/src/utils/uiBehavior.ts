export const INTERACTION_DEBOUNCE_MS = 1000
export const LOADING_SPINNER_DELAY_MS = 600
export const DEFAULT_INFINITE_SCROLL_THRESHOLD = 0.65
const FAILED_PAGE_RETRY_MS = 5000

/**
 * The pause after a page that failed. A paged list asks for more as soon as it
 * is not loading, so without it the list would ask again without end.
 */
export const waitAfterFailedPage = () =>
  new Promise<void>((resolve) => setTimeout(resolve, FAILED_PAGE_RETRY_MS))
