/** Files of other systems (index.php, backup.sql): a store has none, and its own addresses never end like this. */
const FOREIGN_FILE = /\.(?:php\d?|phtml|aspx?|jspx?|cgi|env|sql|bak)\/?$/i;
/** Hidden files and folders (/.env, /.git/config), but not /.well-known. */
const HIDDEN = /\/\.(?!well-known(?:\/|$))/i;
const WORDPRESS = /^\/(?:wordpress|phpmyadmin|cgi-bin|wp-(?:admin|content|includes|json))(?:\/|$)/i;

/**
 * An address only a scanner looking for weak spots asks for (or an old link to a shop on another system). Answered with
 * a plain 404, without rendering a page or looking the store up.
 */
export function isScannerAddress(path: string): boolean {
  return FOREIGN_FILE.test(path) || HIDDEN.test(path) || WORDPRESS.test(path);
}
