/** Say what to do about a camera or microphone that would not start. */
export function mediaErrorMessage(error: unknown, device: 'camera' | 'microphone'): string {
  if (!navigator.mediaDevices?.getUserMedia) {
    return `Your browser only allows ${device} access on a secure (https) page.`
  }
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return `Your browser is blocking the ${device}. Allow it from the icon beside the address bar, then try again.`
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No ${device} was found on this device.`
    case 'NotReadableError':
      return `Another app is using the ${device}. Close it, then try again.`
    default:
      return `The ${device} could not be started. Please try again.`
  }
}
