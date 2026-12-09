// LaunchPad is LaunchDarkly's own component library, so the prototype looks like
// part of the product rather than a separate tool.
import '@launchpad-ui/tokens/fonts.css';
import '@launchpad-ui/tokens/index.css';
import '@launchpad-ui/tokens/themes.css';
import '@launchpad-ui/components/styles/base.css';
import '@launchpad-ui/components/styles/themes.css';
import '@launchpad-ui/components/style.css';
import '@launchpad-ui/icons/style.css';
import './styles.css';

import sprite from '@launchpad-ui/icons/sprite.svg?raw';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';

// LaunchPad icons are references into one sprite, which has to be in the page.
const icons = document.createElement('div');
icons.setAttribute('aria-hidden', 'true');
icons.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
icons.innerHTML = sprite;
document.body.prepend(icons);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
