"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";
import { subscribeUserProfile } from "@/lib/repository";
import type { UserProfile } from "@/lib/types";

interface AuthContextValue {
  firebaseReady: boolean;
  authUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  profileMissing: boolean;
  error: string | null;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseReady: false,
  authUser: null,
  profile: null,
  loading: true,
  profileMissing: false,
  error: null,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [profileMissing, setProfileMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      return;
    }

    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setAuthUser(user);
      setError(null);

      if (!user) {
        setProfile(null);
        setProfileMissing(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      unsubProfile = subscribeUserProfile(
        user.uid,
        (nextProfile) => {
          setProfile(nextProfile);
          setProfileMissing(nextProfile === null);
          setLoading(false);
        },
        (err) => {
          setError(err.message);
          setLoading(false);
        },
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseReady: isFirebaseConfigured,
        authUser,
        profile,
        loading,
        profileMissing,
        error,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
