// Web and TypeScript fallback. Metro resolves logrocket.native.ts on devices.
export function useLogRocketTest(_uid: string | undefined): void {
  // Mobile SDK must never be imported by the web bundle.
}
