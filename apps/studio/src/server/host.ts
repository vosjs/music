// Who the server answers. It listens on loopback only, and it also reads the Host of every request: a page on
// another site can make a browser send a request here under a name it controls (DNS rebinding), and that
// request arrives from loopback like any other. A Host that is not this server's own address is refused.

/** the Host values the server answers to on `port` */
export const ownHosts = (port: number) => [`127.0.0.1:${port}`, `localhost:${port}`]

/** true when the Host header names this server's own loopback address and port */
export function hostAllowed(host: string | undefined, port: number): boolean {
  if (typeof host !== 'string') return false
  return ownHosts(port).includes(host.trim().toLowerCase())
}

/** true when a write may be taken: it names no Origin (not a browser), or the page's own */
export function originAllowed(origin: string | undefined, port: number): boolean {
  if (origin === undefined) return true
  return ownHosts(port).some((h) => origin.trim().toLowerCase() === `http://${h}`)
}
