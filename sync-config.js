// Accounts are off while these are empty. Paste the values from Firebase: Project settings > General > Your apps.
// They are public by design; firestore.rules is what protects people's data.
window.SYNC_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: '',
  google: true // also offer Google sign-in; set to false if that provider is off
};
