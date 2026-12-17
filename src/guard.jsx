// If one page breaks, only that page says so: the rest of DropWave keeps working (it used to go black).
import { Component } from 'react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { Button } from './components.jsx';

export class PageGuard extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error('[page]', this.props.name, error); }
  componentDidUpdate(prev) { if (prev.name !== this.props.name && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div data-page-error className="grid h-full place-items-center p-8 text-center">
        <div className="max-w-[420px]">
          <TriangleAlert className="mx-auto h-9 w-9 text-warn" />
          <h1 className="mt-4 font-display text-[19px] font-semibold">This page didn’t open</h1>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">The rest of DropWave still works, and transfers carry on.</p>
          <p data-no-translate className="mt-3 break-words font-mono text-[11.5px] text-faint">{String(this.state.error?.message || this.state.error).slice(0, 200)}</p>
          <Button variant="soft" className="mx-auto mt-5" onClick={() => this.setState({ error: null })}><RotateCw className="h-4 w-4" /> Try again</Button>
        </div>
      </div>
    );
  }
}
