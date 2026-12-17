/** The component around the app: it sees every touch and gives the SDK its way into React's tree. */
import { Component, createElement, type ComponentType, type ReactNode } from "react";
import { View } from "react-native";
import type { Client } from "./client";

const FILL = { flex: 1 };

export function createWrap(client: Client) {
  return function wrap<P extends object>(App: ComponentType<P>): ComponentType<P> {
    class InsightFlowRoot extends Component<P> {
      static displayName = "InsightFlowRoot";
      private laidOut = false;

      componentDidMount(): void {
        client.attach(this as never);
      }

      componentWillUnmount(): void {
        client.detach(this as never);
      }

      private onLayout = (): void => {
        if (this.laidOut) return;
        this.laidOut = true;
        client.laidOut();
      };

      render(): ReactNode {
        return createElement(View, { style: FILL, collapsable: false, onLayout: this.onLayout, ...client.touchHandlers }, createElement(App, this.props));
      }
    }
    return InsightFlowRoot as unknown as ComponentType<P>;
  };
}
