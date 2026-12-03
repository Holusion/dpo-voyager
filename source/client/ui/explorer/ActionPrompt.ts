/**
 * 3D Foundation Project
 * Copyright 2025 Smithsonian Institution
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import CustomElement, { customElement, html } from "@ff/ui/CustomElement";

////////////////////////////////////////////////////////////////////////////////

/**
 * Idle interaction hint: a curved "<-->" arrow near the bottom of the view, with a highlight swinging
 * back and forth along it, shown while CVOrbitNavigation sways the camera. Both the swing and the
 * show/hide loop are CSS animations.
 */
@customElement("sv-action-prompt")
export default class ActionPrompt extends CustomElement
{
    protected firstConnected()
    {
        super.firstConnected();
        this.classList.add("sv-action-prompt");
    }

    protected render()
    {
        // The arc is drawn in a viewport that scales with the hint's width; its end tangents keep the same angle
        // (atan(22 / 48) = 24.62°), so the tips are fixed-size paths placed at its ends (2%, 2/14) and rotated to match.
        return html`<div class="sv-prompt-hint" aria-hidden="true">
            <svg class="sv-prompt-arrow">
                <svg viewBox="0 0 100 14" preserveAspectRatio="none"><path d="M2 2Q50 24 98 2"/></svg>
                <svg x="2%" y="14.286%" overflow="visible"><path transform="rotate(24.62)" d="M6-5 0 0l6 5"/></svg>
                <svg x="98%" y="14.286%" overflow="visible"><path transform="rotate(-24.62)" d="M-6-5 0 0l-6 5"/></svg>
            </svg>
        </div>`;
    }
}
