import type {FamilyMember} from '../types';

interface AvatarProps {
  member: FamilyMember;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  active?: boolean;
}

const sizeClasses: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
};

export function Avatar({member, size = 'md', active = false}: AvatarProps) {
  return (
    <span
      style={{
        backgroundColor: member.avatarBg,
        color: member.avatarText,
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight select-none ${sizeClasses[size]} ${
        active ? 'ring-2 ring-accent ring-offset-2 ring-offset-canvas' : ''
      }`}
      aria-hidden="true"
    >
      {member.initials}
    </span>
  );
}
