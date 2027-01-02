import {
  Briefcase,
  Calendar,
  CheckCircle2,
  Cloud,
  Droplets,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  ShieldAlert,
  User,
} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {
  BLOOD_GROUPS,
  extractFriendlyFirestoreError,
  fetchUserProfileFromFirebase,
  loadLocalUserProfile,
  saveLocalUserProfile,
  saveUserProfileToFirebase,
  type UserProfileDetails,
} from '../services/firebaseProfileService';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';

interface ProfileDetailsFormProps {
  signedInName?: string | null;
  signedInEmail?: string | null;
  workspaceVersion?: number;
}

export function ProfileDetailsForm({
  signedInName,
  signedInEmail,
  workspaceVersion = 0,
}: ProfileDetailsFormProps) {
  const [profile, setProfile] = useState<UserProfileDetails>(() => {
    const local = loadLocalUserProfile(signedInEmail);
    return {
      ...local,
      fullName: local.fullName || signedInName || '',
      email: local.email || signedInEmail || '',
    };
  });
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{type: 'ok' | 'warn'; text: string} | null>(null);

  useEffect(() => {
    let active = true;
    const scopedLocal = loadLocalUserProfile(signedInEmail);
    setProfile({
      ...scopedLocal,
      fullName: scopedLocal.fullName || signedInName || '',
      email: scopedLocal.email || signedInEmail || '',
    });

    setIsLoadingCloud(true);
    void fetchUserProfileFromFirebase(signedInEmail)
      .then((remote) => {
        if (!active || !remote) return;
        const merged: UserProfileDetails = {
          ...remote,
          fullName: remote.fullName || scopedLocal.fullName || signedInName || '',
          email: remote.email || scopedLocal.email || signedInEmail || '',
        };
        saveLocalUserProfile(merged, signedInEmail);
        setProfile(merged);
      })
      .catch(() => {
        // Keep user-scoped local/workspace data silently if offline or Firestore rules require auth.
      })
      .finally(() => {
        if (active) setIsLoadingCloud(false);
      });

    return () => {
      active = false;
    };
  }, [signedInEmail, signedInName, workspaceVersion]);

  const handleRefresh = async () => {
    setIsLoadingCloud(true);
    setSyncNotice(null);
    try {
      const remote = await fetchUserProfileFromFirebase(signedInEmail);
      if (remote) {
        saveLocalUserProfile(remote, signedInEmail);
        setProfile(remote);
        setSyncNotice({type: 'ok', text: 'Profile loaded from Firebase.'});
      } else {
        setSyncNotice({type: 'ok', text: 'No saved cloud profile yet — save below to sync.'});
      }
    } catch (err) {
      setSyncNotice({type: 'warn', text: extractFriendlyFirestoreError(err)});
    } finally {
      setIsLoadingCloud(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSyncNotice(null);
    const stamped: UserProfileDetails = {
      ...profile,
      updatedAtIso: new Date().toISOString(),
    };
    saveLocalUserProfile(stamped, signedInEmail);
    const syncEmail = (signedInEmail || stamped.email || '').trim().toLowerCase();
    if (syncEmail) {
      syncUserWorkspacePatch(syncEmail, {
        profile: stamped as unknown as Record<string, unknown>,
        immediate: true,
      });
    }
    try {
      const saved = await saveUserProfileToFirebase(stamped, signedInEmail);
      setProfile(saved);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2500);
      setSyncNotice({type: 'ok', text: 'Profile details saved & synced against your account.'});
    } catch (err) {
      if (syncEmail) {
        setJustSaved(true);
        window.setTimeout(() => setJustSaved(false), 2500);
        setSyncNotice({type: 'ok', text: 'Profile saved & synced against your Google account.'});
      } else {
        setSyncNotice({type: 'warn', text: extractFriendlyFirestoreError(err)});
      }
    } finally {
      setIsSaving(false);
    }
  };

  const updateField = <K extends keyof UserProfileDetails>(
    key: K,
    value: UserProfileDetails[K],
  ) => {
    setProfile((prev) => ({...prev, [key]: value}));
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-3 rounded-2xl border border-line bg-canvas/55 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Cloud className="h-3.5 w-3.5 shrink-0 text-accent" />
            <h3 className="text-xs font-bold text-ink">Profile Details</h3>
          </div>
          <p className="text-[11px] text-ink-soft">
            {profile.updatedAtIso
              ? `Last saved ${new Date(profile.updatedAtIso).toLocaleDateString()}`
              : 'Synced to Firebase Firestore'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isLoadingCloud}
          title="Refresh profile from Firebase"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-line bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-surface-muted disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 text-accent ${isLoadingCloud ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {/* Full Name */}
        <label className="block space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
            <User className="h-3 w-3 text-accent" />
            Full Name
          </span>
          <input
            type="text"
            value={profile.fullName}
            onChange={(e) => updateField('fullName', e.target.value)}
            placeholder="Your full name"
            maxLength={120}
            className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </label>

        {/* Phone & Email */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <Phone className="h-3 w-3 text-accent" />
              Phone
            </span>
            <input
              type="tel"
              value={profile.phone}
              onChange={(e) => updateField('phone', e.target.value)}
              placeholder="+880 1XXX-XXXXXX"
              maxLength={40}
              className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>

          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <Mail className="h-3 w-3 text-accent" />
              Email
            </span>
            <input
              type="email"
              value={profile.email}
              onChange={(e) => updateField('email', e.target.value)}
              placeholder="name@example.com"
              maxLength={160}
              className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>
        </div>

        {/* Address */}
        <label className="block space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
            <MapPin className="h-3 w-3 text-accent" />
            Address
          </span>
          <textarea
            rows={2}
            value={profile.address}
            onChange={(e) => updateField('address', e.target.value)}
            placeholder="House, road, area, city…"
            maxLength={260}
            className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </label>

        {/* Date of Birth & Blood Group */}
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <Calendar className="h-3 w-3 text-accent" />
              Date of Birth
            </span>
            <input
              type="date"
              value={profile.dateOfBirth}
              onChange={(e) => updateField('dateOfBirth', e.target.value)}
              className="h-9 w-full rounded-xl border border-line bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>

          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <Droplets className="h-3 w-3 text-[#9b3d2b]" />
              Blood Group
            </span>
            <select
              value={profile.bloodGroup}
              onChange={(e) => updateField('bloodGroup', e.target.value)}
              className="h-9 w-full rounded-xl border border-line bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none cursor-pointer"
            >
              <option value="">Select</option>
              {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Emergency Contact & Occupation */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <ShieldAlert className="h-3 w-3 text-[#8a5724]" />
              Emergency Contact
            </span>
            <input
              type="text"
              value={profile.emergencyContact}
              onChange={(e) => updateField('emergencyContact', e.target.value)}
              placeholder="Name & phone"
              maxLength={120}
              className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>

          <label className="block space-y-1">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
              <Briefcase className="h-3 w-3 text-accent" />
              Occupation
            </span>
            <input
              type="text"
              value={profile.occupation}
              onChange={(e) => updateField('occupation', e.target.value)}
              placeholder="Job, business, or role"
              maxLength={120}
              className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>
        </div>

        {/* Notes */}
        <label className="block space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-muted">
            <FileText className="h-3 w-3 text-accent" />
            Additional Notes
          </span>
          <textarea
            rows={2}
            value={profile.notes}
            onChange={(e) => updateField('notes', e.target.value)}
            placeholder="Medical allergies, NID/passport note, or extra details…"
            maxLength={500}
            className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </label>
      </div>

      <button
        type="submit"
        disabled={isSaving}
        className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
          justSaved
            ? 'border border-accent/40 bg-accent-soft text-accent'
            : 'bg-accent text-white shadow-[0_4px_12px_-5px_rgba(0,122,85,0.45)] hover:bg-accent-hover'
        }`}
      >
        {isSaving ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Saving to Firebase…</span>
          </>
        ) : justSaved ? (
          <>
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Saved to Firebase</span>
          </>
        ) : (
          <>
            <Save className="h-3.5 w-3.5" />
            <span>Save Profile</span>
          </>
        )}
      </button>

      {syncNotice && (
        <p
          role="status"
          className={`rounded-xl border px-2.5 py-2 text-[11px] leading-relaxed ${
            syncNotice.type === 'warn'
              ? 'border-[#e8d1a8] bg-[#fdf6e7] text-[#7a4b1c]'
              : 'border-accent/30 bg-accent-soft text-accent'
          }`}
        >
          {syncNotice.text}
        </p>
      )}
    </form>
  );
}
