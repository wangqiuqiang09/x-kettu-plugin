declare const kettu: {
  view: string
  locale: string
  params: Record<string, string>
  theme: { mode: string }
  postMessage(message: object): void
  onMessage(callback: (message: any) => void): void
  onTheme(callback: (theme: { mode: string }) => void): void
  onLocale(callback: (locale: string) => void): void
}
interface ParentNode {
  querySelector(selector: '#back' | '#forward'): HTMLButtonElement
  querySelectorAll(selector: '#narrow-nav button'): NodeListOf<HTMLButtonElement>
}
declare function createNavigation(host: typeof kettu, tr: (zh: string, en: string) => string, show: (id: string) => void): {
  state(): { trail: string, nextPage: boolean }
  links(links: { back: boolean, forward: boolean }): void
  start(ids: string[]): void
  visit(id: string): void
}
