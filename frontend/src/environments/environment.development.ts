// Local development. demoMode enables the seeded fake-user dropdown; the API only
// honours it when its own DEMO_MODE=true against a local database.
export const environment = {
  production: false,
  demoMode: true,
  apiBaseUrl: 'http://localhost:3000/api/v1',
  supabaseUrl: '',
  supabasePublishableKey: ''
};
