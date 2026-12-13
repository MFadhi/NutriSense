/** src/api/auth.js */
import { get, post, patch } from './client';
import { mockAuth } from './mock/mockAdapter';

const isMock = import.meta.env.VITE_USE_MOCK === 'true';

export const login = (email, password) =>
  isMock ? mockAuth.login(email, password) : post('/auth/login', { email, password }, { timeoutMs: 60000 });

export const register = (email, password, diet_type, display_name) =>
  isMock ? mockAuth.register(email, password, diet_type) : post('/auth/register', { email, password, diet_type, display_name }, { timeoutMs: 60000 });

export const refresh = () =>
  isMock ? mockAuth.refresh() : post('/auth/refresh', {});

export const getMe = () =>
  isMock ? mockAuth.getMe() : get('/auth/me');

export const updateMe = (patch_body) =>
  isMock ? mockAuth.updateMe(patch_body) : patch('/auth/me', patch_body);
