import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Bar } from './Bar'
import { Panel } from './Replay'
import './style.css'

class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError(): { broken: boolean } {
    return { broken: true }
  }
  override render(): ReactNode {
    if (!this.state.broken) return this.props.children
    return (
      <div className="empty alone">
        <h2>This page stopped working</h2>
        <p>Your data is safe, and recording goes on if it was on.</p>
        <button className="main-button" onClick={() => window.location.reload()}>Load the page again</button>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Safety>{window.location.hash === '#bar' ? <Bar /> : window.location.hash === '#replay' ? <Panel /> : <App />}</Safety></StrictMode>)
