import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  deleteUser,
  reload,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';

const envConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
  databaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim(),
};

const requiredEnvEntries: Array<[string, string | undefined]> = [
  ['VITE_FIREBASE_API_KEY', envConfig.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', envConfig.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', envConfig.projectId],
  ['VITE_FIREBASE_STORAGE_BUCKET', envConfig.storageBucket],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', envConfig.messagingSenderId],
  ['VITE_FIREBASE_APP_ID', envConfig.appId],
];

const missingEnvKeys = requiredEnvEntries
  .filter(([, value]) => !value)
  .map(([key]) => key);

const hasCompleteEnvConfig = missingEnvKeys.length === 0;

if (!hasCompleteEnvConfig) {
  console.warn(
    `[Firebase] Missing environment variable(s): ${missingEnvKeys.join(', ')}. ` +
      'Falling back to firebase-applet-config.json.',
  );
}

const firebaseConfig = hasCompleteEnvConfig
  ? {
      apiKey: envConfig.apiKey as string,
      authDomain: envConfig.authDomain as string,
      projectId: envConfig.projectId as string,
      storageBucket: envConfig.storageBucket as string,
      messagingSenderId: envConfig.messagingSenderId as string,
      appId: envConfig.appId as string,
    }
  : {
      apiKey: appletFirebaseConfig.apiKey,
      authDomain: appletFirebaseConfig.authDomain,
      projectId: appletFirebaseConfig.projectId,
      storageBucket: appletFirebaseConfig.storageBucket,
      messagingSenderId: appletFirebaseConfig.messagingSenderId,
      appId: appletFirebaseConfig.appId,
    };

// Only pass appletFirebaseConfig.firestoreDatabaseId when targeting the same project.
// For a separate project supplied via .env, use VITE_FIREBASE_DATABASE_ID or default DB.
const resolvedDatabaseId = hasCompleteEnvConfig
  ? envConfig.databaseId ||
    (envConfig.projectId === appletFirebaseConfig.projectId
      ? appletFirebaseConfig.firestoreDatabaseId
      : undefined)
  : appletFirebaseConfig.firestoreDatabaseId;

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = resolvedDatabaseId
  ? getFirestore(app, resolvedDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const isUsingEnvFirebaseConfig = hasCompleteEnvConfig;
export const activeFirebaseProjectId = firebaseConfig.projectId;

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';

    // Permission denied confirms Firestore is reachable and enforcing security rules.
    if (
      code === 'permission-denied' ||
      message.includes('Missing or insufficient permissions')
    ) {
      return true;
    }

    if (
      code === 'unavailable' ||
      message.includes('the client is offline') ||
      message.includes('Permission denied on the service')
    ) {
      console.warn(
        `[Firebase] Unable to reach Firestore for project "${firebaseConfig.projectId}". ` +
          'Ensure Cloud Firestore is created/enabled, the API key allows firestore.googleapis.com, ' +
          'and VITE_FIREBASE_DATABASE_ID is set if you use a non-default database.',
      );
      return false;
    }

    return true;
  }
}

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
export const signInWithEmailPassword = (email: string, password: string) =>
  signInWithEmailAndPassword(auth, email, password);
export const signUpWithEmailPassword = (email: string, password: string) =>
  createUserWithEmailAndPassword(auth, email, password);
export const sendVerificationEmail = (user: User) => sendEmailVerification(user);
export const sendResetPasswordEmail = (email: string) =>
  sendPasswordResetEmail(auth, email);
export const updateAuthDisplayName = (user: User, displayName: string) =>
  updateProfile(user, { displayName });
export const deleteAuthUser = (user: User) => deleteUser(user);
export const reloadAuthUser = (user: User) => reload(user);
export const logOut = () => signOut(auth);
