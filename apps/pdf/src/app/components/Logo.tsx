export function Logo({ size = 32 }: { size?: number }) {
  return (
    <img width={size} height={size} src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" aria-hidden="true" />
  );
}
