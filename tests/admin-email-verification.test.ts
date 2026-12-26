import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
  getIdTokenResult: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendEmailVerification: vi.fn()
}));

vi.mock('../services/firebase', () => ({ db: {}, auth: {} }));
vi.mock('firebase/auth', () => mocks);
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: async () => ({ exists: () => false }),
  setDoc: vi.fn(),
  serverTimestamp: vi.fn()
}));

import { getArabicAuthErrorMessage, loginAdmin, registerAdmin, verifyIsAdmin, TRUSTED_ADMIN_EMAILS } from '../services/auth';

const email = TRUSTED_ADMIN_EMAILS[0];
const signedIn = (verified: boolean, address = email) => {
  const user: any = { uid: 'u1', email: address, emailVerified: verified };
  mocks.getIdTokenResult.mockResolvedValue({ claims: { email: address, email_verified: verified } });
  mocks.signInWithEmailAndPassword.mockResolvedValue({ user });
  mocks.createUserWithEmailAndPassword.mockResolvedValue({ user });
  return user;
};

describe('Auth error messages', () => {
  it('names a broken site configuration instead of blaming the user', () => {
    expect(getArabicAuthErrorMessage('auth/api-key-not-valid.-please-pass-a-valid-api-key.')).toContain('مفتاح API');
    expect(getArabicAuthErrorMessage('auth/operation-not-allowed')).toContain('غير مفعّل');
  });

  it('shows the code of an unknown error', () => {
    expect(getArabicAuthErrorMessage('auth/something-new')).toContain('auth/something-new');
  });
});

describe('Admin email must be verified', () => {
  beforeEach(() => Object.values(mocks).forEach(m => m.mockReset()));

  it('does not treat an unverified trusted email as admin', async () => {
    expect(await verifyIsAdmin(signedIn(false))).toBe(false);
    expect(await verifyIsAdmin(signedIn(true))).toBe(true);
    expect(await verifyIsAdmin(signedIn(true, 'someone@example.com'))).toBe(false);
  });

  it('sends the link again and closes the session when an unverified admin logs in', async () => {
    const user = signedIn(false);
    await expect(loginAdmin(email, 'secret1')).rejects.toThrow('ADMIN_EMAIL_NOT_VERIFIED');
    expect(mocks.sendEmailVerification).toHaveBeenCalledWith(user);
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it('sends the link and closes the session after first-time registration', async () => {
    const user = signedIn(false);
    await registerAdmin(email, 'secret1');
    expect(mocks.sendEmailVerification).toHaveBeenCalledWith(user);
    expect(mocks.signOut).toHaveBeenCalled();
  });
});
