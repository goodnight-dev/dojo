# Perl dev tooling (linter + formatter), installed into ./local with Carton
# so every clone uses the same versions. Bootstrap in a mise shell (targets
# the pinned perl, not Homebrew's):
#
#   cpan -T Carton      # one-time: install the Carton installer
#   carton install      # reads this file + cpanfile.snapshot, writes ./local
#
# Then invoke the tools through Carton, e.g. `carton exec perlcritic`.

requires 'Perl::Critic';
requires 'Perl::Tidy';
