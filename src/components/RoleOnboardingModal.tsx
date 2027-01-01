import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { readResume } from '../lib/resume';
import { UserRole } from '../types/rova';
import { RovaWordmark } from './RovaSplashScreen';

interface RoleOnboardingProps {
  email: string;
  initialName: string;
  canSelectAdmin: boolean;
  onComplete: (role: UserRole, displayName: string, phone: string) => Promise<void>;
  onSignOut: () => void;
}

/** Première connexion : un nom et un téléphone, pour que le chauffeur puisse appeler. */
export function RoleOnboarding({ email, initialName, canSelectAdmin, onComplete, onSignOut }: RoleOnboardingProps) {
  const { t } = useLanguage();
  const [displayName, setDisplayName] = useState(initialName);
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resume = readResume();
    setSaving(true);
    setFailed(false);
    try {
      await onComplete(canSelectAdmin ? 'super_admin' : resume && 'workspace' in resume ? 'independent_driver' : 'business_owner', displayName, phone);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const input = 'mt-1.5 w-full min-h-[56px] rounded-2xl bg-[var(--rova-surface)] px-4 text-base';
  return (
    <div className="min-h-screen bg-white text-[var(--rova-ink)]">
      <header className="bg-[var(--rova-accent)] text-white">
        <div className="max-w-xl mx-auto px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-8">
          <RovaWordmark size="lg" inverse />
          <h1 className="mt-9 font-display text-[38px] leading-[1.03] font-extrabold tracking-[-0.03em]">{t('Votre numéro, et c’est tout.', 'Your number, and that is all.')}</h1>
          <p className="mt-3 text-white/85">{t('Le chauffeur pourra vous appeler.', 'So your driver can call you.')}</p>
        </div>
      </header>
      <form onSubmit={submit} className="max-w-xl mx-auto px-5 pt-7 pb-10 space-y-5">
        <label className="block font-semibold">{t('Téléphone', 'Phone')}
          <input type="tel" required autoFocus autoComplete="tel" pattern="[0-9+ ]{8,20}" placeholder="07 00 00 00 00" value={phone} onChange={(e) => setPhone(e.target.value)} className={input} />
        </label>
        <label className="block font-semibold">{t('Nom', 'Name')}
          <input required autoComplete="name" maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={input} />
        </label>
        {failed && <p role="alert" className="text-[var(--rova-error)] font-semibold">{t('Non enregistré. Réessayez.', 'Not saved. Try again.')}</p>}
        <button type="submit" disabled={saving} className="w-full min-h-[64px] rounded-[20px] bg-[var(--rova-accent)] text-white font-display text-xl font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
          {saving && <Loader2 className="w-5 h-5 animate-spin" />}{t('Continuer', 'Continue')}
        </button>
        <p className="text-sm text-[var(--rova-muted)]">{email} · <button type="button" onClick={onSignOut} className="underline cursor-pointer">{t('Changer de compte', 'Use another account')}</button></p>
      </form>
    </div>
  );
}
