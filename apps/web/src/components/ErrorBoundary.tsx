import { Component, type ReactNode } from 'react'
import { Button } from './ui'

/** Un fallo en una seccion no debe dejar toda la aplicacion en blanco. */
export class ErrorBoundary extends Component<{ children: ReactNode; title: string }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="grid h-full min-h-60 place-items-center p-8 text-center">
        <div className="max-w-md">
          <p className="font-semibold">{this.props.title}</p>
          <p className="mt-1 text-[13px] text-muted">{this.state.error.message}</p>
          <Button className="mt-4" onClick={() => this.setState({ error: null })}>Reintentar</Button>
        </div>
      </div>
    )
  }
}
