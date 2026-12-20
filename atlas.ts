// Optional local fallback when the resolver cannot return Atlas DNS TXT records.
export function connectionUri(uri: string) {
  const hosts = process.env.MONGO_ATLAS_HOSTS;
  if (
    !hosts ||
    !uri.startsWith("mongodb+srv://") ||
    process.env.RENDER === "true"
  )
    return uri;
  if (!URL.canParse(uri)) throw Error("Invalid Atlas URI");
  const url = new URL(uri);
  const domain = url.hostname.split(".").slice(1).join(".");
  const nodes = hosts.split(",");
  if (
    !/^[a-z0-9-]+\.mongodb\.net$/i.test(domain) ||
    !nodes.every(
      (node) =>
        /^[a-z0-9-]+\.[a-z0-9-]+\.mongodb\.net:27017$/i.test(node) &&
        node.endsWith("." + domain + ":27017"),
    )
  )
    throw Error("Check MONGO_ATLAS_HOSTS against Atlas");
  return (
    "mongodb://" +
    url.username +
    ":" +
    url.password +
    "@" +
    hosts +
    url.pathname +
    "?tls=true&authSource=admin&retryWrites=true&w=majority"
  );
}
