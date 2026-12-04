export default {
  async fetch(request) {
    const url = new URL(request.url);
    const dest = new URL(url.pathname + url.search, "https://videosaver-8mu.pages.dev");
    return Response.redirect(dest.toString(), 301);
  },
};
