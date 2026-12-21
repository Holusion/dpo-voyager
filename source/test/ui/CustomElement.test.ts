import { expect } from "chai";

import CustomElement, { html } from "@ff/ui/CustomElement";

class RenderElement extends CustomElement
{
    count = 0;

    protected render()
    {
        return html`<span>${this.count}</span>`;
    }
}
customElements.define("test-render-element", RenderElement);

describe("CustomElement", function(){
  let element: RenderElement;

  beforeEach(function(){
    element = new RenderElement();
  });
  afterEach(function(){
    element.remove();
  });

  it("clears its children before the first render", async function(){
    element.appendChild(document.createElement("p"));
    document.body.appendChild(element);
    await element.updateComplete;
    expect(element.querySelector("p")).to.be.null;
    expect(element.querySelector("span").textContent).to.equal("0");
  });

  it("keeps children appended outside of render() when it renders again", async function(){
    document.body.appendChild(element);
    await element.updateComplete;
    const popup = element.appendChild(document.createElement("div"));

    element.count = 1;
    element.requestUpdate();
    await element.updateComplete;

    expect(popup.parentElement).to.equal(element);
    expect(element.querySelector("span").textContent).to.equal("1");
  });
});
