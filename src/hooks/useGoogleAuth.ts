import {useEffect, useState} from 'react';
import {
  getGoogleAuthSnapshot,
  subscribeGoogleAuth,
  type GoogleAuthSnapshot,
} from '../services/googleAuth';

export function useGoogleAuth() {
  const [snapshot, setSnapshot] = useState<GoogleAuthSnapshot>(() =>
    getGoogleAuthSnapshot(),
  );

  useEffect(() => {
    return subscribeGoogleAuth(setSnapshot);
  }, []);

  return {
    isChecking: snapshot.isChecking,
    isSignedIn: Boolean(snapshot.user && snapshot.token),
    user: snapshot.user,
    token: snapshot.token,
  };
}
