import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from 'axios';
import { PlexLibraryResponse } from '../plex-api/interfaces/library.interfaces';
import { PLEX_PAGE_SIZE } from '../plex-api/plex-api.constants';
import cacheManager, { Cache } from './cache';
import { applyHttpRetry } from './httpRetry';
import { describeRequestTarget } from './requestLogging';
import { rejectWebPage } from './webPageAnswer';

type PlexApiOptions = {
  hostname: string;
  port: number;
  https?: boolean;
  token: string;
  timeout?: number;
};

type RequestOptions = {
  uri: string;
  extraHeaders?: Record<string, string>;
  signal?: AbortSignal;
  timeout?: number;
};

class PlexApi {
  private cache: Cache;
  private options: PlexApiOptions;
  private axios: AxiosInstance;

  constructor(options: PlexApiOptions) {
    this.options = options;
    this.cache = cacheManager.getCache('plexguid');

    const baseURL =
      this.getServerScheme() + options.hostname + ':' + options.port;

    this.axios = axios.create({
      baseURL,
      timeout: options.timeout,
      headers: {
        Accept: 'application/json',
        'X-Plex-Token': this.options.token,
      },
    });
    applyHttpRetry(this.axios, { onResponse: rejectWebPage });
  }

  async query<T>(
    options: RequestOptions | string,
    useCache: boolean = true,
  ): Promise<T> {
    if (typeof options === 'string') {
      options = {
        uri: options,
      };
    }

    const cacheKey = this.serializeCacheKey(options);

    if (useCache && this.cache.data.has(cacheKey)) {
      return this.cache.data.get<T>(cacheKey);
    } else {
      const response = await this.getQuery<T>(options);
      if (useCache && response) this.cache.data.set(cacheKey, response);
      return response;
    }
  }

  /** Leaves `response` as the cached answer to `options`, as `query` would. */
  remember<T>(options: RequestOptions | string, response: T): void {
    if (typeof options === 'string') {
      options = { uri: options };
    }
    this.cache.data.set(this.serializeCacheKey(options), response);
  }

  /**
   * Queries all items with the given options, will fetch all pages.
   *
   * @param {RequestOptions} options - The options for the query.
   * @param {boolean} [useCache=true] - Whether to use the cache for the query.
   * @param {AbortSignal} [signal] - Aborts the paginated sweep between pages.
   * @param {function} [onProgress] - Called after each page with the running
   *   count of items fetched so far and Plex's reported totalSize, so callers
   *   can surface progress on long sweeps. Not invoked when totalSize is absent.
   * @param {number} [pageSize] - Rows to request per page. Raise it on long
   *   sweeps to cut round trips; Plex is free to return fewer and the loop
   *   corrects for that.
   * @return {Promise<T[]>} - A promise that resolves to an array of T.
   */
  async queryAll<T>(
    options: RequestOptions,
    useCache: boolean = true,
    signal?: AbortSignal,
    onProgress?: (progress: { fetched: number; totalSize: number }) => void,
    pageSize: number = PLEX_PAGE_SIZE.QUERY_ALL,
  ): Promise<T> {
    // vars
    let result = undefined;
    let next = true;
    let offset = 0;
    let fetched = 0;
    const requestSignal = signal ?? options.signal;
    options = {
      ...options,
      extraHeaders: {
        ...options.extraHeaders,
        'X-Plex-Container-Start': `${offset}`,
        'X-Plex-Container-Size': `${pageSize}`,
      },
      signal: requestSignal,
    };

    // loop responses
    while (next) {
      requestSignal?.throwIfAborted();
      const query: PlexLibraryResponse = await this.query(options, useCache);
      const items = query?.MediaContainer
        ? this.getDataValue(query.MediaContainer)
        : undefined;

      if (result === undefined) {
        // if first response, replace result
        result = query;
      } else if (items) {
        // if next response, add to previous result
        this.appendToData(result.MediaContainer, items as any[]);
      }

      const received = Array.isArray(items) ? items.length : 0;
      fetched += received;
      const totalSize = query?.MediaContainer?.totalSize;
      if (onProgress && typeof totalSize === 'number') {
        onProgress({ fetched, totalSize });
      }

      // Advance by what Plex actually returned, never by what we asked for.
      // Plex may hand back a shorter page than X-Plex-Container-Size, and
      // stepping by the requested size would skip every row it withheld - a
      // silent truncation for callers that have no totalSize check of their
      // own. Stepping by `received` also makes an empty page terminate the
      // sweep instead of looping to the end of totalSize.
      if (
        received > 0 &&
        typeof totalSize === 'number' &&
        fetched < totalSize
      ) {
        offset += received;
        options.extraHeaders['X-Plex-Container-Start'] = `${offset}`;
      } else {
        next = false;
      }
    }
    return result as unknown as T;
  }

  private getQuery<T>(options: RequestOptions) {
    return this.request<T>('GET', options);
  }

  deleteQuery(options: RequestOptions) {
    return this.request('DELETE', options);
  }

  postQuery<T>(options: RequestOptions) {
    return this.request<T>('POST', options);
  }

  putQuery<T>(options: RequestOptions) {
    return this.request<T>('PUT', options);
  }

  private getServerScheme() {
    if (this.options.https != null) {
      return this.options.https ? 'https://' : 'http://';
    }
    return this.options.port === 443 ? 'https://' : 'http://';
  }

  private async request<T>(method: string, options: RequestOptions) {
    const requestConfig: AxiosRequestConfig = {
      url: options.uri,
      method,
      headers: options.extraHeaders,
      signal: options.signal,
      timeout: options.timeout,
    };

    try {
      const response = await this.axios.request(requestConfig);
      return response.data as T;
    } catch (error) {
      const url = describeRequestTarget(
        this.axios.defaults.baseURL,
        options.uri,
      );

      if (error instanceof AxiosError) {
        if (error.code === 'ERR_CANCELED') {
          const reason = options.signal?.reason;
          throw reason instanceof DOMException
            ? reason
            : new DOMException('The operation was aborted.', 'AbortError');
        }

        if (error.response?.status === 403) {
          throw new Error(
            `${requestConfig.method} ${url} failed: Plex Server denied request due to lack of managed user permissions! In case of a delete request, delete content must be allowed in plex-media-server options.`,
            { cause: error },
          );
        } else if (error.response?.status === 401) {
          throw new Error(
            `${requestConfig.method} ${url} failed: Plex Server denied request`,
            { cause: error },
          );
        } else if (error.response?.status) {
          throw new Error(
            `${requestConfig.method} ${url} failed with exception: Plex Server didnt respond with a valid 2xx status code, response code: ${error.response?.status}`,
            { cause: error },
          );
        } else {
          throw new Error(
            `${requestConfig.method} ${url} failed with exception: ${error}`,
            { cause: error },
          );
        }
      } else {
        const causeCode = (error as { cause?: { code?: string } })?.cause?.code;
        throw new Error(
          `${requestConfig.method} ${url} failed with exception: ${error}${causeCode ? `, error code: ${causeCode}` : ''}`,
          { cause: error },
        );
      }
    }
  }

  /**
   * Drop every cached response whose request uri contains `fragment`.
   *
   * queryAll caches one entry per page, and the cache key is the serialized
   * request options, so a paginated read leaves several keys that all carry the
   * uri. Matching on the uri is the only way to clear them together.
   */
  invalidateCachedUri(fragment: string): void {
    const stale = this.cache.data
      .keys()
      .filter((key) => key.includes(fragment));
    if (stale.length > 0) {
      this.cache.data.del(stale);
    }
  }

  private serializeCacheKey(params: Record<string, unknown>) {
    try {
      return `${JSON.stringify(params)}`;
    } catch (error) {
      return undefined;
    }
  }

  /**
   * Retrieves the first array value from an object.
   *
   * @param {Record<string, T>} obj - The object to retrieve the value from.
   * @returns {T | undefined} - The first array value found in the object, or undefined if no array value is found.
   */
  private getDataValue<T>(obj: Record<string, T>): T | undefined {
    const keys = Object.keys(obj);

    // Find the first key that has an array value
    const arrayKey = keys.find((key) => Array.isArray(obj[key]));

    // If a key with an array value is found, return the corresponding value
    if (arrayKey !== undefined) {
      return obj[arrayKey];
    } else {
      return undefined; // No key with an array value found
    }
  }

  /**
   * Appends an array of items to the first array property in a given object.
   *
   * @param {Record<string, T>} obj - The object to append the items to.
   * @param {T[]} newItem - The items to append to the object.
   * @returns {Record<string, T>} - The object with the items appended to the specified property.
   */
  private appendToData<T>(
    obj: Record<string, T>,
    newItem: T[],
  ): Record<string, T> {
    const keys = Object.keys(obj);

    // Find the first key that has an array value
    const arrayKey = keys.find((key) => Array.isArray(obj[key]));

    if (arrayKey !== undefined) {
      const arrayValue = obj[arrayKey];

      // Ensure that the value is an array
      if (Array.isArray(arrayValue)) {
        // If it's an array, append the new item
        obj[arrayKey] = [...arrayValue, ...newItem] as T;
      }
    }
    return obj;
  }

  public async getStatus(): Promise<boolean> {
    try {
      // `/identity` (not `/`): returns the server MediaContainer without the
      // 401 that bare `/` gives behind reverse proxies.
      const status: { MediaContainer: any } = await this.query(
        { uri: `/identity` },
        false,
      );
      return status?.MediaContainer ? true : false;
    } catch (error) {
      return false;
    }
  }
}

export default PlexApi;
