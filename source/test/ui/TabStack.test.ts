import { expect } from "chai";

import TabStack from "../../client/ui/story/TabStack";

describe("TabStack", function(){
  let stack: TabStack;

  beforeEach(function(){
    stack = new TabStack();
    document.body.appendChild(stack);
  });
  afterEach(function(){
    stack.remove();
  });

  it("shows its first tab", function(){
    const first = stack.addTab(document.createElement("div"), "One");
    const second = stack.addTab(document.createElement("div"), "Two", "eye");
    expect(stack.activeTab).to.equal(first);
    expect(first.panel.hidden).to.be.false;
    expect(second.panel.hidden).to.be.true;
    expect(first.header.hasAttribute("active")).to.be.true;
    expect(second.header.querySelector("ff-icon").getAttribute("name")).to.equal("eye");
    expect(first.header.querySelector("ff-icon")).to.be.null;
  });

  it("activates a tab when its header is clicked", function(){
    stack.addTab(document.createElement("div"), "One");
    const second = stack.addTab(document.createElement("div"), "Two");
    let changes = 0;
    document.body.addEventListener(TabStack.changeEvent, () => changes++, { once: true });
    second.header.click();
    expect(second.active).to.be.true;
    expect(second.panel.hidden).to.be.false;
    expect(changes).to.equal(1);
  });

  it("shows the first available tab once the active one is unavailable", async function(){
    const tabs = [ "One", "Two", "Three" ].map(text => stack.addTab(document.createElement("div"), text));
    tabs[0].available = false;
    tabs[1].available = false;
    expect(tabs[0].active).to.be.true;
    expect(tabs[0].header.hidden).to.be.true;
    await stack.updateComplete;
    expect(tabs[2].active).to.be.true;
  });

  it("keeps the active tab when no tab is available", async function(){
    const tabs = [ "One", "Two" ].map(text => stack.addTab(document.createElement("div"), text));
    tabs.forEach(tab => tab.available = false);
    await stack.updateComplete;
    expect(tabs[0].active).to.be.true;
  });
});
