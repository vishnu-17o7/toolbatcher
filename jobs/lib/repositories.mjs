// Knows the many addresses of one and the same source code.
//
// The vulnerability data names the repository that a project is written in. conda-forge often names the place where its
// finished versions are, and many projects have copies of their repository elsewhere. All of those get one name here:
// "owner/project" for GitHub, and the host with the path for everything else.

/** Apache's projects have their finished versions on half a dozen hosts. */
const APACHE = '^(?:(?:archive|dlcdn|downloads)\\.apache\\.org/(?:dist/)?|apache\\.org/(?:dist|dyn/closer\\.(?:lua|cgi))/|dist\\.apache\\.org/repos/dist/(?:release|dev)/)';

/** Where finished versions are, as host and path, and the repository that they come from. */
const RELEASES = [
  [/^ftp\.gnu\.org\/gnu\/libidn\/libidn2-/, 'gitlab.com/libidn/libidn2'],
  [/^(?:ftp|ftpmirror|mirrors\.[\w.]+|mirrors)\.gnu\.org\/(?:pub\/)?(?:gnu\/)?([\w+-]+)\//, 'savannah.gnu.org/$1'],
  [/^mirrors\.ocf\.berkeley\.edu\/gnu\/([\w+-]+)\//, 'savannah.gnu.org/$1'],
  [/^download(?:-mirror)?\.savannah\.(?:non)?gnu\.org\/releases\/([\w+-]+)\//, 'savannah.gnu.org/$1'],
  [/^(?:download|ftp)\.gnome\.org\/(?:pub\/gnome\/)?sources\/([\w.+-]+)\//, 'gitlab.gnome.org/gnome/$1'],
  [/^(?:ftp\.)?gnupg\.org\/ftp\/gcrypt\/([\w-]+)\//, 'git.gnupg.org/$1'],
  [/^(?:x|xorg\.freedesktop)\.org\/(?:releases|archive|pub)\/individual\/xserver\//, 'gitlab.freedesktop.org/xorg/xserver'],
  [/^(?:x|xorg\.freedesktop)\.org\/(?:releases|archive|pub)\/individual\/(app|lib|proto)\/([a-z][\w-]*?)-\d/, 'gitlab.freedesktop.org/xorg/$1/$2'],
  [/^xcb\.freedesktop\.org\/dist\/libxcb-/, 'gitlab.freedesktop.org/xorg/lib/libxcb'],
  [/^(dbus|poppler|wayland)\.freedesktop\.org\/(?:releases\/)?(?:\w+\/)?\1-\d/, 'gitlab.freedesktop.org/$1/$1'],
  [/^(?:www\.)?freedesktop\.org\/software\/([\w-]+)\/releases?\//, 'gitlab.freedesktop.org/$1/$1'],
  [/^gitlab\.freedesktop\.org\/api\/v4\/projects\/\d+\/packages\/generic\/([\w-]+)\//, 'gitlab.freedesktop.org/$1/$1'],
  [/^gstreamer\.freedesktop\.org\/src\//, 'gstreamer/gstreamer'],
  [/^cairographics\.org\/releases\/(cairo|pixman)-/, 'gitlab.freedesktop.org/$1/$1'],
  [new RegExp(`${APACHE}xerces/c/`), 'apache/xerces-c'],
  [new RegExp(`${APACHE}([\\w-]+)/`), 'apache/$1'],
  [/^(?:sourceware\.org\/(?:pub|ftp)|fedorahosted\.org\/releases\/e\/l)\/elfutils\//, 'sourceware.org/elfutils'],
  [/^(?:(?:downloads|download|prdownloads)\.)?sourceforge\.net\/(?:projects?\/|sourceforge\/)?([\w.+-]+)\//, 'sourceforge.net/$1'],
  [/^(?:mirrors\.edge\.)?kernel\.org\/pub\/software\/scm\/git\//, 'git/git'],
  [/^(?:mirrors\.edge\.)?kernel\.org\/pub\/linux\/utils\/util-linux\//, 'util-linux/util-linux'],
  [/^download\.osgeo\.org\/libtiff\//, 'gitlab.com/libtiff/libtiff'],
  [/^download\.osgeo\.org\/geos\//, 'libgeos/geos'],
  [/^download\.osgeo\.org\/postgis\//, 'postgis/postgis'],
  [/^download\.osgeo\.org\/geotiff\//, 'osgeo/libgeotiff'],
  [/^download\.osgeo\.org\/(gdal|proj)\//, 'osgeo/$1'],
  [/^downloads\.xiph\.org\/releases\/(\w+)\//, 'xiph/$1'],
  [/^storage\.googleapis\.com\/downloads\.webmproject\.org\/releases\/webp\//, 'webmproject/libwebp'],
  [/^storage\.googleapis\.com\/aom-releases\//, 'aomedia.googlesource.com/aom'],
  [/^invisible-island\.net\/archives\/ncurses\//, 'mirror/ncurses'],
  [/^python\.org\/ftp\/python\//, 'python/cpython'],
  [/^sqlite\.org\/\d{4}\//, 'sqlite/sqlite'],
  [/^openldap\.org\/software\/download\//, 'openldap/openldap'],
  [/^ftp\.postgresql\.org\/pub\/source\//, 'postgres/postgres'],
  [/^cache\.ruby-lang\.org\/pub\/ruby\//, 'ruby/ruby'],
  [/^static\.rust-lang\.org\/dist\//, 'rust-lang/rust'],
  [/^cpan\.org\/src\//, 'perl/perl5'],
  [/^(?:cdn|dev)\.mysql\.com\//, 'mysql/mysql-server'],
  [/^ffmpeg\.org\/releases\//, 'ffmpeg/ffmpeg'],
  [/^nginx\.org\/download\//, 'nginx/nginx'],
  [/^curl\.(?:se|haxx\.se)\/download\//, 'curl/curl'],
  [/^openssl\.org\/source\//, 'openssl/openssl'],
  [/^zlib\.net\//, 'madler/zlib'],
  [/^(?:web\.mit\.edu\/kerberos|kerberos\.org)\/dist\/krb5\//, 'krb5/krb5'],
  [/^(?:cdn|ftp)\.openbsd\.org\/pub\/openbsd\/openssh\/portable\//, 'openssh/openssh-portable'],
  [/^(?:download\.)?samba\.org\/(?:pub\/)?rsync\//, 'git.samba.org/rsync'],
  [/^downloads\.isc\.org\/isc\/bind9\//, 'gitlab.isc.org/isc-projects/bind9'],
  [/^thekelleys\.org\.uk\/dnsmasq\//, 'thekelleys.org.uk/dnsmasq'],
  [/^wireshark\.org\/download\//, 'gitlab.com/wireshark/wireshark'],
  [/^download\.qemu\.org\//, 'gitlab.com/qemu-project/qemu'],
  [/^libssh\.org\/files\//, 'gitlab.com/libssh/libssh-mirror'],
  [/^heasarc\.gsfc\.nasa\.gov\/ftp\/software\/fitsio\//, 'heasarc/cfitsio'],
  [/^dicom\.offis\.de\/download\/dcmtk\//, 'dcmtk/dcmtk'],
  [/^mupdf\.com\/downloads\//, 'git.ghostscript.com/mupdf'],
  [/^mujs\.com\/downloads\//, 'ccxvii/mujs'],
  [/^lftp\.yar\.ru\/ftp\//, 'lavv17/lftp'],
  [/^deb\.debian\.org\/debian\/pool\/main\/u\/unzip\//, 'madler/unzip'],
];

/** Copies, and projects that have moved. The name on the right is the one that is used here. */
const SAME = {
  'savannah.gnu.org/binutils': 'sourceware.org/binutils-gdb',
  'savannah.gnu.org/gdb': 'sourceware.org/binutils-gdb',
  'gitlab.com/gnutools/binutils-gdb': 'sourceware.org/binutils-gdb',
  'bminor/binutils-gdb': 'sourceware.org/binutils-gdb',
  'savannah.gnu.org/glibc': 'sourceware.org/glibc',
  'savannah.gnu.org/libc': 'sourceware.org/glibc',
  'bminor/glibc': 'sourceware.org/glibc',
  'savannah.gnu.org/gcc': 'gcc-mirror/gcc',
  'gcc.gnu.org/gcc': 'gcc-mirror/gcc',
  'gvisor/gvisor': 'google/gvisor',
  'savannah.gnu.org/freetype': 'gitlab.freedesktop.org/freetype/freetype',
  'savannah.gnu.org/freetype/freetype2': 'gitlab.freedesktop.org/freetype/freetype',
  'gitlab.com/freetype/freetype': 'gitlab.freedesktop.org/freetype/freetype',
  'freetype/freetype': 'gitlab.freedesktop.org/freetype/freetype',
  'emacs-mirror/emacs': 'savannah.gnu.org/emacs',
  'gitlab.com/gnuwget/wget': 'savannah.gnu.org/wget',
  'savannah.gnu.org/wget2': 'gitlab.com/gnuwget/wget2',
  'savannah.gnu.org/libidn2': 'gitlab.com/libidn/libidn2',
  'libidn/libidn2': 'gitlab.com/libidn/libidn2',
  'savannah.gnu.org/libtasn1': 'gitlab.com/gnutls/libtasn1',
  'savannah.gnu.org/nettle': 'git.lysator.liu.se/nettle/nettle',
  'git.gnupg.org/gnutls': 'gitlab.com/gnutls/gnutls',
  'gitlab.com/federicomenaquintero/bzip2': 'gitlab.com/bzip2/bzip2',
  'meta/zstd': 'facebook/zstd',
  'glennrp/libpng': 'pnggroup/libpng',
  'sourceforge.net/libpng': 'pnggroup/libpng',
  'sourceforge.net/freeglut': 'freeglut/freeglut',
  'sourceforge.net/freeimage': 'danoli3/freeimage',
  'chromium.googlesource.com/webm/libwebp': 'webmproject/libwebp',
  'chromium.googlesource.com/webm/libvpx': 'webmproject/libvpx',
  'gitlab.freedesktop.org/gstreamer/gstreamer': 'gstreamer/gstreamer',
  'mirror/libx11': 'gitlab.freedesktop.org/xorg/lib/libx11',
  'artifexsoftware/ghostpdl': 'git.ghostscript.com/ghostpdl',
  'artifexsoftware/ghostpdl-downloads': 'git.ghostscript.com/ghostpdl',
  'git.ffmpeg.org/ffmpeg': 'ffmpeg/ffmpeg',
  'code.ffmpeg.org/ffmpeg/ffmpeg': 'ffmpeg/ffmpeg',
  'git.openldap.org/openldap/openldap': 'openldap/openldap',
  'git.osgeo.org/gitea/geos/geos': 'libgeos/geos',
  'git.osgeo.org/gitea/postgis/postgis': 'postgis/postgis',
  'gitlab.kitware.com/cmake/cmake': 'kitware/cmake',
  'gitlab.kitware.com/vtk/vtk': 'kitware/vtk',
  'code.qt.io/qt/qtbase': 'qt/qtbase',
  'code.qt.io/qt/qtsvg': 'qt/qtsvg',
  'karelzak/util-linux': 'util-linux/util-linux',
  'rsyncproject/rsync': 'git.samba.org/rsync',
  'wayned/rsync': 'git.samba.org/rsync',
  'qemu/qemu': 'gitlab.com/qemu-project/qemu',
  'git.qemu.org/qemu': 'gitlab.com/qemu-project/qemu',
  'git.libssh.org/projects/libssh': 'gitlab.com/libssh/libssh-mirror',
  'gitlab.com/git-scm/git': 'git/git',
  'code.googlesource.com/re2': 'google/re2',
};

/** On these hosts a repository always has an owner and a name, and everything behind that is about something in it. */
const TWO_PARTS = new Set(['github.com', 'codeload.github.com', 'raw.githubusercontent.com', 'bitbucket.org', 'codeberg.org', 'git.sr.ht']);
const GITHUB = /^(?:codeload\.github\.com|raw\.githubusercontent\.com|github\.com)\//;

/** Where in an address the repository ends and something in it begins. */
const INSIDE = /\/(?:-|\+|snapshot|repository|uploads|archive|releases|tarball|raw|tree|blob|commit|issues)(?:\/|$).*/;

/** One name for a repository on GitHub that is given as "Owner/Project", even when there is a path behind it. */
export const onGitHub = (path) => repositoryIn(`https://github.com/${path}`);

/** One name for the repository in an address, or for the one that a file with a finished version comes from. */
export function repositoryIn(address) {
  const [, host, rest] = /^(?:git\+)?[a-z]+:\/\/(?:[^/@]*@)?(?:www\.)?([\w.-]+)(?::\d+)?\/+([^?#]+)/i.exec(String(address ?? '')) ?? [];
  if (!host) return undefined;
  const place = `${host}/${rest}`.toLowerCase().replace(/\/+/g, '/');
  let name;
  for (const [releases, repository] of RELEASES) {
    if (releases.test(place)) {
      name = place.match(releases)[0].replace(releases, repository);
      break;
    }
  }
  if (!name) {
    name = place.replace(/\.git(?:\/.*)?$/, '');
    if (TWO_PARTS.has(host.toLowerCase())) name = name.split('/').slice(0, 3).join('/').replace(/\.git$/, '');
    else name = name.replace(INSIDE, '');
    // Savannah has half a dozen hosts and folders for the same thing, and others put "git" or "cgit" before the name.
    name = name.replace(/\/$/, '')
      .replace(/^[\w.]*savannah\.(?:non)?gnu\.org\/(?:c?git|r|cgit\.cgi)\//, 'savannah.gnu.org/')
      .replace(/^gitbox\.apache\.org\/repos\/asf\//, 'apache/')
      .replace(/^git\.code\.sf\.net\/p\/([^/]+)\/.*/, 'sourceforge.net/$1')
      .replace(/^((?:sourceware|gcc\.gnu|git\.qemu)\.org)\/c?git\//, '$1/')
      .replace(GITHUB, '');
    if (!name.includes('/')) return undefined;
  }
  return SAME[name] ?? (name.startsWith('gnome/') ? `gitlab.gnome.org/${name}` : name);
}
