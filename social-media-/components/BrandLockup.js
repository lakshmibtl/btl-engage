'use client';

export default function BrandLockup({
  compact = false,
  showLogo = true,
  showWordmark = false,
}) {
  const logoOnly = showLogo && !showWordmark;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: logoOnly ? 'center' : 'flex-start',
        gap: compact ? '8px' : '10px',
        minWidth: 0,
      }}
    >
      {showLogo && (
        <img
          src="/highbtlogo-tm-1.png"
          alt="Brihaspathi"
          style={{
            display: 'block',
            width: compact ? '120px' : logoOnly ? '100%' : '100%',
            maxWidth: compact ? '120px' : '200px',
            height: 'auto',
          }}
        />
      )}
      {showWordmark && (
        <span
          style={{
            fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif",
            fontWeight: 700,
            fontSize: compact ? '18px' : '22px',
            color: '#0047AB',
            whiteSpace: 'nowrap',
          }}
        >
          Brihaspathi
        </span>
      )}
    </div>
  );
}
