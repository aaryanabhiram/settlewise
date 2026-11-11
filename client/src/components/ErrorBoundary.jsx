// If something goes wrong while a page is being drawn (a bug, or an answer in a shape nobody
// expected), React would otherwise remove the whole screen. This shows a message and a way
// back instead. React only supports this through a class component.

import { Component } from "react";
import { HOME_LINK } from "../router.js";

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="alert" className="error">
          Something went wrong while showing this page. <a href={HOME_LINK}>Go to your groups</a> or reload the page.
        </p>
      );
    }
    return this.props.children;
  }
}
