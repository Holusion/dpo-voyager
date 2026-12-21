import { expect } from "chai";

import Publisher from "@ff/core/Publisher";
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

class WatchElement extends CustomElement
{
    target: Publisher = null;
    calls = 0;
    renders = 0;
    targetWatch = this.watch(() => [ this.target, null ], () => this.calls++);

    protected render()
    {
        this.renders++;
        return html``;
    }
}
customElements.define("test-watch-element", WatchElement);

describe("CustomElement.watch", function(){
  let element: WatchElement;
  let first: Publisher;
  let second: Publisher;

  beforeEach(function(){
    first = new Publisher({ knownEvents: false });
    second = new Publisher({ knownEvents: false });
    element = new WatchElement();
    element.target = first;
  });
  afterEach(function(){
    element.remove();
  });

  it("subscribes while the element is connected", function(){
    first.emit("value");
    expect(element.calls).to.equal(0);

    document.body.appendChild(element);
    first.emit("value");
    expect(element.calls).to.equal(1);

    element.remove();
    first.emit("value");
    expect(element.calls).to.equal(1);
  });

  it("subscribes to the targets listed when refreshed", function(){
    document.body.appendChild(element);
    element.target = second;
    element["refreshWatches"]();

    first.emit("value");
    second.emit("value");
    expect(element.calls).to.equal(1);
  });

  it("watches the given events of a publisher", function(){
    const events = new WatchElement();
    events["watch"](() => [ [ first, [ "change", "update" ] ] ], () => events.calls++);
    document.body.appendChild(events);

    first.emit("value");
    first.emit("change");
    first.emit("update");
    expect(events.calls).to.equal(2); // its own target watch has no target
    events.remove();
  });

  it("renders again on reconnection, for events missed meanwhile", async function(){
    document.body.appendChild(element);
    await element.updateComplete;
    const renders = element.renders;

    element.remove();
    document.body.appendChild(element);
    await element.updateComplete;
    expect(element.renders).to.equal(renders + 1);
  });

  it("requests a render on events by default", async function(){
    const rendering = new DefaultWatchElement();
    rendering.target = first;
    document.body.appendChild(rendering);
    await rendering.updateComplete;
    const renders = rendering.renders;

    first.emit("value");
    await rendering.updateComplete;
    expect(rendering.renders).to.equal(renders + 1);
    rendering.remove();
  });
});

class DefaultWatchElement extends CustomElement
{
    target: Publisher = null;
    renders = 0;
    targetWatch = this.watch(() => [ this.target ]);

    protected render()
    {
        this.renders++;
        return html``;
    }
}
customElements.define("test-default-watch-element", DefaultWatchElement);
