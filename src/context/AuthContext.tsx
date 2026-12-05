import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import type { AuthActorDTO } from '../types/index.ts';

interface AuthContextValue {
  firebaseUser: User | null;
  actor: AuthActorDTO | null;
  loading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  refreshActor: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [actor, setActor] = useState<AuthActorDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchActor = useCallback(async (user: User | null) => {
    if (!user) {
      setActor(null);
      setLoading(false);
      return;
    }

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/me', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        setActor(null);
        setAuthError(
          payload.error || 'This Google account is not authorized for Gratilo Admin.'
        );
      } else {
        const data = (await res.json()) as { actor: AuthActorDTO };
        setActor(data.actor);
        setAuthError(null);
      }
    } catch {
      setActor(null);
      setAuthError('Unable to verify your session right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        void fetchActor(user);
      } else {
        setActor(null);
        setAuthError(null);
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, [fetchActor]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await fetchActor(cred.user);
    } catch (err) {
      const msg = (err as Error)?.message || 'Sign-in was cancelled.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Google sign-in could not be completed. Please allow popups and try again.');
      }
      setLoading(false);
    }
  }, [fetchActor]);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
    setActor(null);
    setAuthError(null);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  }, []);

  const refreshActor = useCallback(async () => {
    await fetchActor(auth.currentUser);
  }, [fetchActor]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        actor,
        loading,
        authError,
        signInWithGoogle,
        signOut,
        getIdToken,
        refreshActor,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
