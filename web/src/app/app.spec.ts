import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  it('renders the playground title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Ask Valentina');
  });
});
