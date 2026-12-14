import https from 'node:https';

// Dedicated Agent scoped solely to 127.0.0.1 loopback connections to Riot's self-signed client APIs.
const loopbackAgent = new https.Agent({
  rejectUnauthorized: false,
});

export function localHttpsGetJson<T>(
  urlString: string,
  headers: Record<string, string> = {},
  timeoutMs = 2000,
): Promise<T> {
  const url = new URL(urlString);
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    return Promise.reject(new Error(`Refusing insecure loopback request to non-local host: ${url.hostname}`));
  }

  return new Promise<T>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        agent: loopbackAgent,
        headers: {
          Accept: 'application/json',
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            reject(new Error(`HTTP ${status}: ${text.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(text) as T);
          } catch (err) {
            reject(err);
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

export function localHttpsGetBuffer(
  urlString: string,
  headers: Record<string, string> = {},
  timeoutMs = 2500,
): Promise<{ buf: Buffer; contentType: string }> {
  const url = new URL(urlString);
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    return Promise.reject(new Error(`Refusing insecure loopback request to non-local host: ${url.hostname}`));
  }

  return new Promise<{ buf: Buffer; contentType: string }>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        agent: loopbackAgent,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            reject(new Error(`HTTP ${status}`));
            return;
          }
          const contentType = String(res.headers['content-type'] || 'image/png');
          resolve({ buf: Buffer.concat(chunks), contentType });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}
