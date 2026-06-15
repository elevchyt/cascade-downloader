import type { CascadeApi } from './index'

declare global {
  interface Window {
    cascade: CascadeApi
  }
}

export {}
