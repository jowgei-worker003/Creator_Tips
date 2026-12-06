import fs from 'node:fs';
import path from 'node:path';

function resolveFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
      projectId?: string;
    };
    if (firebaseConfig.projectId) {
      return firebaseConfig.projectId;
    }
  }
  return 'starlit-citadel-9h7sp';
}

const FIREBASE_PROJECT_ID = resolveFirebaseProjectId();

type JoseModule = typeof import('jose');
const importEsm = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<JoseModule>;

let verifierPromise: Promise<{
  jwks: ReturnType<JoseModule['createRemoteJWKSet']>;
  jwtVerify: JoseModule['jwtVerify'];
}> | null = null;

async function getFirebaseJwtVerifier() {
  if (!verifierPromise) {
    verifierPromise = importEsm('jose').then(({ createRemoteJWKSet, jwtVerify }) => ({
      jwks: createRemoteJWKSet(
        new URL(
          'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
        )
      ),
      jwtVerify,
    }));
  }
  return verifierPromise;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}

/**
 * Verifies Firebase Authentication ID tokens via Google's official JWKS endpoint
 * using dynamic ESM `import('jose')` for CJS/ESM serverless compatibility.
 */
export const adminAuth = {
  async verifyIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
    const { jwks, jwtVerify } = await getFirebaseJwtVerifier();
    const { payload } = await jwtVerify(idToken, jwks, {
      algorithms: ['RS256'],
      audience: FIREBASE_PROJECT_ID,
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
      throw new Error('Invalid Firebase ID token subject.');
    }

    const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : undefined;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (authTime !== undefined && authTime > nowSeconds + 300) {
      throw new Error('Firebase ID token auth_time is in the future.');
    }

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    };
  },
};
