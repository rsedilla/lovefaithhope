/** Static drawn map: no embed, no third-party script, no tracking (SKILL.md §1.11, §2.18). */
export function MapPlaceholder({ label }: { label: string }) {
  return (
    <div className="map" aria-hidden="true">
      <div className="road inset-x-0 top-[44%] h-[18px]" />
      <div className="road inset-y-0 left-[49%] w-[18px]" />
      <div className="road inset-x-0 top-[80%] h-[10px] opacity-70" />
      <div className="road inset-y-0 left-[16%] w-[10px] opacity-70" />
      <span className="label left-2 top-[calc(44%-22px)]">
        Marquina St.
      </span>
      <span className="label left-[calc(49%+24px)] top-[10px]">
        Dasmariñas St.
      </span>
      <div className="pin">
        <span>STP Building</span>
        <svg width="28" height="28" viewBox="0 0 24 24">
          <path className="fill-sage-700" d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" />
          <circle className="fill-peach" cx="12" cy="10" r="2.6" />
        </svg>
      </div>
      <span className="ph">{label}</span>
    </div>
  );
}
