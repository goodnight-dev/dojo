# Carton, which installs the Perl dev tools from cpanfile.snapshot, at an exact
# version, with each distribution it needs that perl 5.42 does not ship. The
# perl and grade jobs in workflows/ci.yml install these with cpm, so every run
# gets the same Carton; CONTRIBUTING says how to move it.

requires 'Carton', '== v1.0.35';

requires 'CPAN::Common::Index', '== 0.010';
requires 'CPAN::DistnameInfo', '== 0.12';
requires 'CPAN::Meta::Check', '== 0.018';
requires 'Capture::Tiny', '== 0.50';
requires 'Class::Tiny', '== 1.008';
requires 'ExtUtils::Config', '== 0.010';
requires 'ExtUtils::Helpers', '== 0.028';
requires 'ExtUtils::InstallPaths', '== 0.015';
requires 'File::Which', '== 1.27';
requires 'File::pushd', '== 1.016';
requires 'HTTP::Tinyish', '== 0.21';
requires 'IPC::Run3', '== 0.049';
requires 'MIME::Base32', '== 1.303';
requires 'Menlo', '== 1.9019';
requires 'Menlo::Legacy', '== 1.9022';
requires 'Module::CPANfile', '== 1.1004';
requires 'Parse::PMFile', '== 0.48';
requires 'Path::Tiny', '== 0.150';
requires 'String::ShellQuote', '== 1.04';
requires 'Tie::Handle::Offset', '== 0.004';
requires 'Try::Tiny', '== 0.32';
requires 'URI', '== 5.40';
requires 'Win32::ShellQuote', '== 0.003001';
requires 'local::lib', '== 2.000029';
