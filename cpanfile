# Perl dev tooling (linter + formatter), installed into ./local with Carton
# so every clone uses the same versions. In a mise shell (the pinned perl,
# not Homebrew's), install Carton as CONTRIBUTING's "Getting set up" shows,
# at the versions in .github/carton.cpanfile, then:
#
#   carton install      # reads this file + cpanfile.snapshot, writes ./local
#
# Then invoke the tools through Carton, e.g. `carton exec perlcritic`.

requires 'Perl::Critic';
requires 'Perl::Tidy';
