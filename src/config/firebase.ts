const FAMILY_DASHBOARD_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyATvVogNc3X1kWHnsZshSEVC86h3uqAooM',
  authDomain: 'family-dashboard-a11bb.firebaseapp.com',
  projectId: 'family-dashboard-a11bb',
  storageBucket: 'family-dashboard-a11bb.firebasestorage.app',
  messagingSenderId: '1001186490965',
  appId: '1:1001186490965:web:b94d550afcb6800bd8b2dc',
} as const;

export const familyFirebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || FAMILY_DASHBOARD_FIREBASE_CONFIG.apiKey,
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || FAMILY_DASHBOARD_FIREBASE_CONFIG.authDomain,
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || FAMILY_DASHBOARD_FIREBASE_CONFIG.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || FAMILY_DASHBOARD_FIREBASE_CONFIG.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    FAMILY_DASHBOARD_FIREBASE_CONFIG.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || FAMILY_DASHBOARD_FIREBASE_CONFIG.appId,
} as const;
