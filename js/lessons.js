// Course content for OS Internals. All prose is original; technical facts are
// common knowledge. Views are declarative specs rendered by js/views.js.

export const MODULES = [
  { id: 'kernel', number: '01', title: 'Kernel & processes', blurb: 'What an operating system owns, and how processes and CPU scheduling work.' },
  { id: 'memory', number: '02', title: 'Virtual memory', blurb: 'Address translation, page tables, the TLB, page faults, replacement, and the heap.' },
  { id: 'concurrency', number: '03', title: 'Concurrency', blurb: 'Threads, races, locks, condition variables, semaphores, and deadlock.' },
  { id: 'storage', number: '04', title: 'Storage & filesystems', blurb: 'From a read syscall down to a device, and how filesystems survive crashes.' },
  { id: 'isolation', number: '05', title: 'Isolation & containers', blurb: 'How processes communicate, and what containers and virtual machines really are.' },
];

const tradeoff = (text) => ({ type: 'tradeoff', label: 'Trade-off', text });
const remember = (text) => ({ type: 'remember', label: 'Remember', text });
const step = (short, title, body, view, callout) => ({ short, title, body, view, callout });

export const LESSONS = [
  // ───────────────────────────────────────────────────────────────────────────
  // Module 01 · Kernel & processes
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'what-is-an-os',
    module: 1,
    title: "The Kernel's Job",
    subtitle: 'An operating system is a resource manager wearing the costume of a friendly machine. Here is what it actually owns.',
    minutes: 8,
    steps: [
      step(
        'Multiplexer',
        'One box, many demands',
        "A running machine has a few CPU cores, one pool of RAM and a handful of devices, yet dozens of programs want all of them at once. The operating system plays two roles: it is a resource manager that divides hardware safely, and an abstraction provider that turns raw devices into processes, files and sockets.",
        {
          kind: 'layers',
          mode: 'stack',
          layers: [
            {
              role: 'programs', label: 'Your programs', detail: 'Dozens of apps compete for one machine.', icon: 'program',
              items: [
                { label: 'Browser', icon: 'browser' },
                { label: 'Editor', icon: 'editor' },
                { label: 'Compiler', icon: 'compiler' },
                { label: '…and more', icon: 'program' },
              ],
            },
            {
              role: 'kernel', label: 'The kernel', detail: 'One privileged program owns the hardware.', icon: 'kernel', tone: 'accent', active: true,
              parts: [
                { label: 'Scheduler', icon: 'cpu' },
                { label: 'Virtual memory', icon: 'ram' },
                { label: 'Filesystems', icon: 'folder' },
                { label: 'Drivers', icon: 'disk' },
                { label: 'Network', icon: 'network' },
              ],
            },
            {
              role: 'hardware', label: 'Hardware', detail: 'Finite, shared, and unable to defend itself.', icon: 'cpu',
              parts: [
                { label: 'CPU', meta: '4 cores', icon: 'cpu', art: 'cpu' },
                { label: 'RAM', meta: 'shared pool', icon: 'ram', art: 'ram' },
                { label: 'Disk', meta: 'blocks', icon: 'disk', art: 'disk' },
                { label: 'NIC', meta: 'packets', icon: 'nic', art: 'nic' },
              ],
            },
          ],
          links: [{ label: 'system calls', active: true }, { label: 'drivers · interrupts', active: true }],
          pulse: true,
          caption: 'The kernel sits between untrusted programs and the physical machine.',
        },
        tradeoff('Sharing multiplies usefulness, but every shared resource needs a policy, a queue and a way to say no.'),
      ),
      step(
        'Two modes',
        'Two modes, one door',
        "The CPU itself enforces at least two privilege levels. User mode cannot touch page tables, disable interrupts or program a disk; kernel mode can. A program crosses the boundary only through a controlled trap called a system call, which switches mode and jumps to a fixed kernel entry point.",
        {
          kind: 'path',
          nodes: [
            { label: 'User code', detail: 'Calls a library wrapper.', state: 'done' },
            { label: 'syscall trap', detail: 'CPU saves state, raises privilege, jumps to kernel entry.', state: 'active', badge: 'door' },
            { label: 'Kernel entry', detail: 'Dispatch by syscall number.', state: 'pending' },
            { label: 'Service routine', detail: 'Validates arguments, does the work.', state: 'pending' },
            { label: 'Return to user', detail: 'Restores state, drops privilege.', state: 'pending' },
          ],
          callouts: [
            { label: 'Hardware assist', text: 'The trap instruction and privilege bits are enforced by the CPU, not by a library.' },
            { label: 'One door', text: 'No user instruction can jump into the middle of the kernel; it must pass through a defined entry.' },
          ],
          caption: 'A system call is a controlled privilege transition.',
        },
        remember("The syscall boundary is the kernel's entire public API. Every check that matters sits near it."),
      ),
      step(
        'Syscall ABI',
        'Anatomy of a system call',
        "In C, write(fd, buf, 4096) looks like an ordinary function call. The library places a syscall number in a register, adds the arguments, and executes a trap instruction. The kernel looks up the handler, checks that fd is open for writing and that buf is a valid user pointer, copies the bytes, then returns a count or a negative error code.",
        {
          kind: 'annotation',
          title: 'user space → kernel → user space',
          lines: [
            { text: 'n = write(fd, buf, 4096);', state: 'active', note: 'libc wrapper' },
            { text: '  // rax = 1 (SYS_write), rdi = fd, rsi = buf, rdx = 4096' },
            { text: '  syscall', state: 'active', note: 'trap → kernel' },
            { text: '  // kernel: look up handler, validate fd and user range, copy, advance offset' },
            { text: '  // return value in rax: bytes written, or -errno encoded' },
            { text: 'return n;', state: 'done', note: 'back in user mode' },
          ],
          annotations: [
            { label: 'Number', text: 'Selects the kernel function. The table is fixed per architecture.' },
            { label: 'Arguments', text: 'Passed in registers or on the user stack, never as trusted pointers.' },
            { label: 'Validation', text: 'The kernel checks descriptors, flags and that user memory really belongs to the caller.' },
            { label: 'Return', text: 'A negative value is turned into -1 with errno set by the wrapper.' },
          ],
          caption: 'What looks like a call is really a mode switch and a careful boundary check.',
        },
        tradeoff('A syscall costs hundreds to thousands of cycles, so programs batch work and libraries buffer.'),
      ),
      step(
        'Monolithic',
        'Monolithic: fast, exposed',
        "Linux puts the scheduler, virtual memory, filesystems, network stack and most drivers in one privileged address space. A service request is usually a direct function call, which is fast, and everything can share locks, caches and data structures. The bill is a large attack surface: one bad driver or memory bug can take down the whole machine.",
        {
          kind: 'layers',
          split: {
            left: {
              title: 'Monolithic kernel', kicker: 'one address space · Linux', tone: 'accent', icon: 'kernel', flow: true,
              items: [
                { label: 'Applications', detail: 'system calls into one kernel', icon: 'program' },
                { label: 'Kernel: FS + net + drivers', detail: 'direct function calls; shared caches and locks', icon: 'kernel', tone: 'accent' },
                { label: 'Hardware', detail: 'CPU · RAM · disk · NIC', icon: 'cpu' },
              ],
              foot: 'Fast hot path; a bad driver can panic everything.',
            },
            right: {
              title: 'Microkernel', kicker: 'small privileged core · seL4, QNX', tone: 'good', icon: 'shield', flow: true,
              items: [
                { label: 'Applications + servers', detail: 'FS, drivers and network run in user mode', icon: 'server' },
                { label: 'Microkernel', detail: 'scheduling · memory · message passing only', icon: 'shield', tone: 'good' },
                { label: 'Hardware', detail: 'CPU · RAM · disk · NIC', icon: 'cpu' },
              ],
              foot: 'Faults stay contained; every request pays for IPC.',
            },
          },
          caption: 'Same hardware, two ways to draw the privilege boundary: one shared kernel versus many isolated servers.',
        },
        tradeoff('Linux chose speed and pragmatism: one address space makes coordination cheap and containment hard.'),
      ),
      step(
        'Microkernel',
        'Microkernel: small, isolated',
        "A microkernel keeps only scheduling, basic memory management and message passing in privileged mode. Filesystems, device drivers and network stacks run as user-space servers. A crashed driver can be restarted instead of rebooting the machine. The price is message passing: each request becomes several IPC hops and context switches, which can hurt throughput on chatty workloads.",
        {
          kind: 'path',
          nodes: [
            { label: 'Client', detail: 'Calls read() through a stub.', state: 'done' },
            { label: 'Send message', detail: 'Request is marshalled into a message.', state: 'active' },
            { label: 'Microkernel', detail: 'Schedules, enforces isolation, routes IPC.', state: 'active', badge: 'privileged' },
            { label: 'FS server', detail: 'Runs in user mode, performs the read.', state: 'pending' },
            { label: 'Reply', detail: 'Another IPC hop returns the data.', state: 'pending' },
          ],
          callouts: [
            { label: 'Win', text: 'A server crash is a restartable component, not a kernel panic.' },
            { label: 'Cost', text: 'More messages, more context switches, more copies — the usual performance complaint.' },
            { label: 'Examples', text: 'seL4, QNX, and research systems keep the privileged core tiny.' },
          ],
          caption: 'Microkernels move complexity out of privileged mode and pay for it in IPC.',
        },
        tradeoff('Isolation is paid for per message: microkernels win where resilience matters more than raw syscall speed.'),
      ),
      step(
        'Abstractions',
        'The abstraction stack',
        "Four abstractions do most of the work. A process turns a CPU into a private, running program. An address space turns RAM into a private, uniform range of bytes. A file turns a storage device into a named sequence of bytes. A socket turns a network into a two-way endpoint. Each hides a physical resource behind a stable interface.",
        {
          kind: 'steps',
          items: [
            { title: 'Process', icon: 'cpu', text: 'Virtual CPU: one program that believes it is running alone on its own processor.', state: 'active', tag: 'CPU' },
            { title: 'Address space', icon: 'ram', text: 'Virtual memory: contiguous-looking bytes, regardless of where they sit in RAM.', state: 'active', tag: 'RAM' },
            { title: 'File', icon: 'file', text: 'Named bytes on disk, with open/read/write/close instead of blocks and heads.', state: 'active', tag: 'STORAGE' },
            { title: 'Socket', icon: 'socket', text: 'A two-way byte stream between endpoints, local or across a network.', state: 'active', tag: 'NETWORK' },
          ],
          caption: 'Each abstraction removes a hardware detail and adds a policy.',
        },
        remember('Everything the OS does is safe multiplexing: give each program the illusion of its own machine while sharing the real one.'),
      ),
    ],
    learn: [
      'What the kernel owns and what it only pretends to own',
      'Why system calls are the only legal door into kernel mode',
      'How monolithic and microkernel designs trade speed for isolation',
    ],
    takeaways: [
      'The OS is a resource manager and an abstraction provider; its core job is safe multiplexing of finite hardware.',
      'A system call is a controlled privilege transition, not a plain function call; its cost and checks are the price of protection.',
      'Monolithic kernels favour speed and shared caches; microkernels favour fault isolation and pay for it in message passing.',
    ],
    quiz: {
      q: 'A device driver running as a user-space server under a microkernel crashes. What is the most likely consequence?',
      options: [
        'The whole machine panics immediately.',
        'The server can be restarted while the kernel and other services keep running.',
        'The hardware device is permanently lost.',
        'The kernel silently patches the driver and continues in kernel mode.',
      ],
      answer: 1,
      explain: 'In a microkernel the driver is an ordinary isolated process. Its crash can be contained and the server restarted, though in-flight requests to it still fail.',
    },
  },

  {
    id: 'processes',
    module: 1,
    title: 'A Process Is More Than a Program',
    subtitle: 'The process is the operating system’s central illusion: one running program, convinced it owns a CPU and a memory of its own.',
    minutes: 9,
    steps: [
      step(
        'Program vs process',
        'From disk to memory',
        "A program is a passive file: code and read-only data sitting on disk. A process is that program made live. Its code and data are mapped into a private address space alongside a heap, a stack, CPU registers, open files and kernel bookkeeping. Two runs of the same binary are two separate processes with separate state.",
        {
          kind: 'memmap',
          regions: [
            { addr: '0x0040_0000', label: 'text', detail: 'machine code, read-only', tag: 'R-X', tone: 'code', size: 1.2 },
            { addr: '0x0040_4000', label: 'data', detail: 'initialised globals', tag: 'RW-', tone: 'data', size: 0.7 },
            { addr: '0x0040_6000', label: 'bss', detail: 'zero-initialised globals', tag: 'RW-', tone: 'data', size: 0.5 },
            { addr: '0x0060_0000', label: 'heap', detail: 'malloc grows upward', tag: 'RW-', tone: 'heap', grows: 'up', size: 1.2 },
            { addr: '0x7f00_0000', label: 'mmap region', detail: 'shared libraries, large allocations', tag: 'RW-', tone: 'mmap', size: 0.9 },
            { addr: '0x7fff_0000', label: 'stack', detail: 'calls and locals grow downward', tag: 'RW-', tone: 'stack', grows: 'down', size: 0.9 },
            { addr: '0xffff_8000', label: 'kernel', detail: 'mapped in every process, hidden from user mode', tag: '---', tone: 'kernel', size: 0.7 },
          ],
          caption: 'One process’s private view of memory. The picture is illustrative; exact addresses are randomised by ASLR.',
        },
        remember('Same binary, two processes: two address spaces, two heaps, two stacks, and usually one shared copy of the read-only code pages.'),
      ),
      step(
        'PCB',
        'What the kernel remembers',
        "When a process is not running, the kernel must remember enough to resume it. The process control block (PCB) holds the process ID, state, saved registers and program counter, stack pointer, page-table base, open-file table, credentials, CPU accounting and pending signals. On Linux this is mostly struct task_struct, with the address space tracked separately.",
        {
          kind: 'kv',
          rows: [
            { k: 'Identity', v: 'PID, parent PID, user and group IDs, capabilities', note: 'Who is allowed to do what.' },
            { k: 'Execution context', v: 'Program counter, stack pointer, registers, flags', note: 'Saved when the process leaves the CPU.' },
            { k: 'Memory', v: 'Page-table base (CR3 on x86), mapped regions', note: 'The root of the process’s address space.' },
            { k: 'Open resources', v: 'File-descriptor table, current directory, signal handlers', note: 'Shared with children after fork().' },
            { k: 'Scheduling', v: 'State, priority, accumulated CPU time', note: 'What the scheduler reads before picking a job.' },
            { k: 'Wait status', v: 'Exit code, pending signals', note: 'Kept until the parent collects it.' },
          ],
          caption: 'The PCB lives in kernel memory; user code never sees it directly.',
        },
        tradeoff('A larger saved context makes a switch more expensive, but it is exactly what lets one CPU juggle many programs.'),
      ),
      step(
        'fork()',
        'fork: clone the process',
        "fork() creates a new process by copying the caller’s page tables, file descriptors and PCB. To avoid copying every byte of memory, parent and child initially point at the same physical pages marked copy-on-write. The first write to a shared page triggers a trap and a private copy. fork() returns twice: the child gets 0, the parent gets the child’s PID.",
        {
          kind: 'path',
          nodes: [
            { label: 'parent calls fork()', detail: 'One process enters the kernel.', state: 'done' },
            { label: 'copy PCB + page tables', detail: 'New PID, new address space metadata, shared open-file entries.', state: 'active' },
            { label: 'mark pages COW', detail: 'Both processes map the same frames read-only and copy-on-write.', state: 'active', badge: 'lazy' },
            { label: 'parent resumes', detail: 'fork() returns the child’s PID.', state: 'done' },
            { label: 'child resumes', detail: 'fork() returns 0 in the new process.', state: 'done' },
          ],
          callouts: [
            { label: 'Cheap until it is not', text: 'A fork of a large process copies page tables and metadata, not the resident data pages.' },
            { label: 'First write', text: 'A write-protection fault allocates a new frame and copies just that one page.' },
          ],
          caption: 'Copy-on-write makes fork() fast for the common fork-then-exec pattern.',
        },
        remember('fork is cheap because it copies bookkeeping, not memory; the cost arrives lazily on the first write.'),
      ),
      step(
        'exec()',
        'exec: replace the image',
        "execve(path, argv, envp) replaces the calling process’s program image. Code, data, heap and stack are torn down and rebuilt from the new file. The PID, credentials and open file descriptors survive, unless a descriptor is marked close-on-exec. A shell therefore runs fork() and then exec() in the child, while the parent waits. If exec fails, the old image keeps running.",
        {
          kind: 'annotation',
          title: 'the fork–exec–wait dance',
          lines: [
            { text: 'pid = fork();', state: 'done', note: 'returns twice' },
            { text: 'if (pid == 0) {', state: 'done' },
            { text: '    execve("/bin/ls", argv, envp);', state: 'active', note: 'success never returns' },
            { text: '    perror("exec");  _exit(127);', state: 'done', note: 'only reached on failure' },
            { text: '}', state: 'done' },
            { text: 'waitpid(pid, &status, 0);', state: 'done', note: 'parent reaps the child' },
          ],
          annotations: [
            { label: 'Survives exec', text: 'PID, parent, process group, open descriptors, resource limits, credentials.' },
            { label: 'Replaced', text: 'Address space, code, data, heap, stack, signal handlers, memory mappings.' },
            { label: 'Why split?', text: 'Between fork and exec the child can redirect fds, change directory and drop privileges.' },
          ],
          caption: 'fork prepares a process; exec loads a new program into it.',
        },
        tradeoff('fork+exec is flexible because the child can adjust its environment in between, at the cost of two syscalls and a metadata copy.'),
      ),
      step(
        'wait()',
        'Wait, zombies, orphans',
        "When a child exits, the kernel keeps its exit status until the parent calls wait() or waitpid(). Until then the dead process is a zombie: its memory is gone, but its PID and PCB entry remain. A parent that never waits leaks zombies. A parent that dies first leaves orphans, which init or a subreaper adopts and reaps.",
        {
          kind: 'states',
          nodes: [
            { id: 'running', label: 'Running', icon: 'cpu', detail: 'Child is executing.', state: 'idle' },
            { id: 'zombie', label: 'Zombie', icon: 'process', detail: 'Exited; status kept, memory freed.', state: 'active' },
            { id: 'orphan', label: 'Orphan', icon: 'folder', detail: 'Adopted when the parent dies.', state: 'idle' },
            { id: 'reaped', label: 'Reaped', icon: 'check', detail: 'wait() collected it; PCB freed.', state: 'good' },
          ],
          transitions: [
            { from: 'Running', to: 'Zombie', label: 'exit()', state: 'active' },
            { from: 'Zombie', to: 'Reaped', label: 'wait()' },
            { from: 'Running', to: 'Orphan', label: 'parent dies' },
            { from: 'Orphan', to: 'Reaped', label: 'adopted' },
          ],
          caption: 'A zombie is a finished process waiting to be collected.',
        },
        remember('A zombie has no memory, only an exit code and a PID. A long-lived zombie is a bookkeeping leak, not a runaway program.'),
      ),
      step(
        'States & switch',
        'States and the context switch',
        "A process moves among new, ready, running, blocked and terminated. A context switch saves the current registers, program counter and stack pointer, then loads another process’s saved state. Because the address space changes, the kernel also writes a new page-table base (CR3 on x86) and may flush or tag TLB entries. A switch costs a few microseconds, plus colder caches afterwards.",
        {
          kind: 'states',
          nodes: [
            { id: 'new', label: 'New', icon: 'process', detail: 'PCB allocated.', state: 'idle' },
            { id: 'ready', label: 'Ready', icon: 'queue', detail: 'Runnable, waiting for CPU.', state: 'idle' },
            { id: 'running', label: 'Running', icon: 'cpu', detail: 'On a CPU core now.', state: 'active' },
            { id: 'blocked', label: 'Blocked', icon: 'sleep', detail: 'Waiting for I/O or a lock.', state: 'idle' },
            { id: 'terminated', label: 'Terminated', icon: 'check', detail: 'Exited; ready to be reaped.', state: 'good' },
          ],
          transitions: [
            { from: 'New', to: 'Ready', label: 'admit' },
            { from: 'Ready', to: 'Running', label: 'dispatch', state: 'active' },
            { from: 'Running', to: 'Ready', label: 'preempt', state: 'active' },
            { from: 'Running', to: 'Blocked', label: 'I/O wait', state: 'active' },
            { from: 'Blocked', to: 'Ready', label: 'I/O done' },
            { from: 'Running', to: 'Terminated', label: 'exit' },
          ],
          caption: 'Five states, six transitions. The PCB holds the saved context whenever a process is off-CPU.',
        },
        tradeoff('Process isolation means each switch must swap address spaces and often flush translations; threads share an address space and switch more cheaply.'),
      ),
    ],
    learn: [
      'What lives inside a process beyond the program file',
      'How fork, exec and wait divide the work of starting and ending a program',
      'Why a context switch has to save both CPU state and memory state',
    ],
    takeaways: [
      'A process is a program plus an address space, CPU context, open resources and kernel bookkeeping.',
      'fork copies metadata and shares pages copy-on-write; exec replaces the image; wait collects the exit status.',
      'The process abstraction turns one CPU and one memory into many private illusions — and every switch has a cost.',
    ],
    quiz: {
      q: 'A parent forks a child and the child immediately calls execve(). Why is the fork still relatively cheap even if the parent uses gigabytes of memory?',
      options: [
        'fork compresses the parent’s memory before copying it.',
        'fork copies page tables and marks pages copy-on-write, so data pages are copied only if written.',
        'fork skips copying anything because execve is called next.',
        'The kernel swaps the parent out to disk while the child execs.',
      ],
      answer: 1,
      explain: 'The child gets copied page-table metadata that points at the same physical frames, marked copy-on-write. Since execve immediately replaces the image, most data pages are never copied at all.',
    },
  },

  {
    id: 'scheduling',
    module: 1,
    title: 'Who Runs Next?',
    subtitle: 'Every scheduler is a bet about the future. Learn the metrics, the classic policies, and what each one quietly gives up.',
    minutes: 11,
    steps: [
      step(
        'Metrics',
        'What a scheduler decides',
        "A scheduler picks which ready job gets the CPU next. Three numbers judge the choice. Turnaround is completion time minus arrival time. Response is first-run time minus arrival time. Waiting is turnaround minus burst — all the time spent ready but not running. Averages hide outliers, so always check the worst job too.",
        {
          kind: 'kv',
          rows: [
            { k: 'Turnaround', v: 'completion − arrival', note: 'How long the whole job took, from showing up to finishing.', tone: 'accent' },
            { k: 'Response', v: 'first run − arrival', note: 'How long until the job got its first taste of CPU.' },
            { k: 'Waiting', v: 'turnaround − burst', note: 'Time spent ready but not running; equal to completion − arrival − burst.' },
            { k: 'Utilisation', v: 'busy time ÷ total time', note: 'Idle gaps waste the machine, but a busy CPU can still be unfair.' },
            { k: 'Fairness', v: 'spread of waiting or response', note: 'Two policies can share an average and feel completely different.' },
          ],
          caption: 'Metrics for one job; a policy is judged on their averages and their worst cases.',
        },
        tradeoff('Turnaround rewards finishing jobs; response rewards starting them. Optimising one usually worsens the other.'),
      ),
      step(
        'FCFS',
        'FCFS and the convoy',
        "First-Come, First-Served runs each job until it finishes. Take A(0,24), B(1,3), C(2,3). A runs from 0 to 24, then B from 24 to 27, then C from 27 to 30. Turnarounds are 24, 26 and 28, averaging 26.0. B and C waited 23 and 25 ticks for CPU time they could have finished in three.",
        {
          kind: 'timeline',
          ticks: [0, 4, 8, 12, 16, 20, 24, 27, 30],
          lanes: [
            { label: 'CPU', segments: [ { start: 0, end: 24, label: 'A · 24', tone: 'a' }, { start: 24, end: 27, label: 'B', tone: 'b' }, { start: 27, end: 30, label: 'C', tone: 'c' } ] },
            { label: 'A', segments: [ { start: 0, end: 24, label: 'running', tone: 'a' } ] },
            { label: 'B', segments: [ { start: 24, end: 27, label: '3', tone: 'b' } ] },
            { label: 'C', segments: [ { start: 27, end: 30, label: '3', tone: 'c' } ] },
          ],
          markers: [{ at: 24, label: 'B starts after 23 ticks ready' }],
          caption: 'FCFS on A(0,24), B(1,3), C(2,3). Average turnaround 26.0; average response 16.0.',
        },
        remember('Convoy effect: one long job at the front makes every short job behind it feel slow, even though the CPU is busy.'),
      ),
      step(
        'SJF',
        'SJF: shortest job first',
        "Shortest Job First keeps the CPU busy, but when it frees up it picks the ready job with the smallest burst. With A(0,7), B(2,4), C(4,1), FCFS runs A, B, C and averages 8.0 turnaround. SJF runs A, then C, then B for an average of 7.0. It needs to know burst lengths in advance — usually a guess.",
        {
          kind: 'timeline',
          ticks: [0, 2, 4, 7, 8, 12],
          lanes: [
            { label: 'CPU', segments: [ { start: 0, end: 7, label: 'A · 7', tone: 'a' }, { start: 7, end: 8, label: 'C', tone: 'c' }, { start: 8, end: 12, label: 'B · 4', tone: 'b' } ] },
            { label: 'A', segments: [ { start: 0, end: 7, tone: 'a' } ] },
            { label: 'B', segments: [ { start: 8, end: 12, tone: 'b' } ] },
            { label: 'C', segments: [ { start: 7, end: 8, tone: 'c' } ] },
          ],
          markers: [{ at: 7, label: 'A ends; C(1) beats B(4)' }],
          caption: 'Non-preemptive SJF. At t=7 both B and C are ready, so the shorter one runs first.',
        },
        tradeoff('SJF minimises average turnaround for a fixed batch, but it needs future knowledge and can starve a long job that keeps losing to newcomers.'),
      ),
      step(
        'STCF',
        'STCF: preempt for the shortest',
        "Shortest Time-to-Completion First adds preemption. Same arrivals A(0,7), B(2,4), C(4,1): A starts, is preempted at 2 for B, B is preempted at 4 for C, then B resumes and A finishes last. A completes at 12, B at 7, C at 5, so average turnaround is 6.0 — better than SJF’s 7.0. Every arrival now triggers a comparison.",
        {
          kind: 'timeline',
          ticks: [0, 2, 4, 5, 7, 12],
          lanes: [
            { label: 'CPU', segments: [ { start: 0, end: 2, label: 'A', tone: 'a' }, { start: 2, end: 4, label: 'B', tone: 'b' }, { start: 4, end: 5, label: 'C', tone: 'c' }, { start: 5, end: 7, label: 'B', tone: 'b' }, { start: 7, end: 12, label: 'A · 5 left', tone: 'a' } ] },
            { label: 'A', segments: [ { start: 0, end: 2, tone: 'a' }, { start: 7, end: 12, tone: 'a' } ] },
            { label: 'B', segments: [ { start: 2, end: 4, tone: 'b' }, { start: 5, end: 7, tone: 'b' } ] },
            { label: 'C', segments: [ { start: 4, end: 5, tone: 'c' } ] },
          ],
          markers: [{ at: 2, label: 'B(4) preempts A(7 left)' }, { at: 4, label: 'C(1) preempts B(2 left)' }],
          caption: 'STCF. Remaining times decide every dispatch: average turnaround 6.0, average response 0.',
        },
        tradeoff('Preempting on every shorter arrival improves turnaround, but each switch costs time and makes cache behaviour less predictable.'),
      ),
      step(
        'RR',
        'Round Robin and the quantum',
        "Round Robin gives each ready job a quantum, then moves it to the back of the queue. Three jobs of burst 5 arriving at 0 with a quantum of 2 finish at 13, 14 and 15, so average turnaround is 14.0 and average response is 2.0. FCFS on the same work gets 10.0 turnaround but 5.0 response. Too small a quantum and switch overhead dominates; too large and RR becomes FCFS.",
        {
          kind: 'timeline',
          ticks: [0, 2, 4, 6, 8, 10, 12, 14, 15],
          lanes: [
            { label: 'CPU', segments: [ { start: 0, end: 2, label: 'A', tone: 'a' }, { start: 2, end: 4, label: 'B', tone: 'b' }, { start: 4, end: 6, label: 'C', tone: 'c' }, { start: 6, end: 8, label: 'A', tone: 'a' }, { start: 8, end: 10, label: 'B', tone: 'b' }, { start: 10, end: 12, label: 'C', tone: 'c' }, { start: 12, end: 13, label: 'A', tone: 'a' }, { start: 13, end: 14, label: 'B', tone: 'b' }, { start: 14, end: 15, label: 'C', tone: 'c' } ] },
            { label: 'A', segments: [ { start: 0, end: 2, tone: 'a' }, { start: 6, end: 8, tone: 'a' }, { start: 12, end: 13, tone: 'a' } ] },
            { label: 'B', segments: [ { start: 2, end: 4, tone: 'b' }, { start: 8, end: 10, tone: 'b' }, { start: 13, end: 14, tone: 'b' } ] },
            { label: 'C', segments: [ { start: 4, end: 6, tone: 'c' }, { start: 10, end: 12, tone: 'c' }, { start: 14, end: 15, tone: 'c' } ] },
          ],
          markers: [{ at: 2, label: 'first quantum expires' }],
          caption: 'Round Robin, quantum 2, on A(0,5), B(0,5), C(0,5). Every job starts within 4 ticks.',
        },
        tradeoff('The quantum is the dial between responsiveness and overhead; no single value is best for every workload.'),
      ),
      step(
        'MLFQ',
        'MLFQ: learn from behaviour',
        "Multi-Level Feedback Queue infers job length from behaviour. New jobs enter the top queue with an 8-tick slice; use the whole slice and you drop to a 16-tick queue, then to plain FIFO. With A(0,60) and B(0,5), A runs 0–8, B finishes 8–13, and A finishes at 65. A priority boost every 50 ticks moves long jobs back up, preventing starvation and gaming by yielding.",
        {
          kind: 'timeline',
          ticks: [0, 8, 13, 29, 50, 65],
          lanes: [
            { label: 'CPU', segments: [ { start: 0, end: 8, label: 'A · Q1', tone: 'a' }, { start: 8, end: 13, label: 'B · Q1', tone: 'b' }, { start: 13, end: 29, label: 'A · Q2', tone: 'a' }, { start: 29, end: 50, label: 'A · Q3 (FIFO)', tone: 'a' }, { start: 50, end: 65, label: 'A · boosted to Q1', tone: 'a' } ] },
            { label: 'A', segments: [ { start: 0, end: 8, tone: 'a' }, { start: 13, end: 29, tone: 'a' }, { start: 29, end: 50, tone: 'a' }, { start: 50, end: 65, tone: 'a' } ] },
            { label: 'B', segments: [ { start: 8, end: 13, tone: 'b' } ] },
          ],
          markers: [{ at: 50, label: 'priority boost' }],
          caption: 'MLFQ with slices 8 / 16 / FIFO and a boost every 50 ticks. A starts late for B, then gets pulled back up at 50.',
        },
        tradeoff('MLFQ learns from the past instead of being told job lengths; the boost is periodic insurance against starvation, paid for by interrupting long jobs.'),
      ),
      step(
        'CFS & costs',
        'CFS and the cost of choosing',
        "Linux’s Completely Fair Scheduler tracks each task’s virtual runtime and always picks the smallest, using a red-black tree to find it in logarithmic time; heavier tasks (lower nice values) accumulate virtual time more slowly. Scheduling is not free: a context switch saves and restores state, swaps page tables and cools caches. Expect a few microseconds of direct cost and often more in lost locality.",
        {
          kind: 'kv',
          rows: [
            { k: 'CFS pick', v: 'Smallest virtual runtime in a red-black tree', note: 'O(log n) to pick and update; weighted by nice value.', tone: 'accent' },
            { k: 'Weight', v: 'Nice −20…+19 changes how fast vruntime grows', note: 'A lower nice value earns more CPU time under contention.' },
            { k: 'Direct switch', v: '~1–5 µs (illustrative)', note: 'Save/restore registers, kernel stack and page-table base.' },
            { k: 'Indirect cost', v: 'Cold L1/L2 caches and TLB misses', note: 'Often larger than the switch itself, and hard to bill to one decision.' },
            { k: 'Timer interrupt', v: 'Accounting, tick handling, possible preemption', note: 'The scheduler needs a clock to notice that time has passed.', tone: 'warn' },
          ],
          caption: 'A modern scheduler is a data structure plus a cost model.',
        },
        remember('Every scheduling policy optimises one metric at another’s expense. Measure on your workload; there is no universal winner.'),
      ),
    ],
    learn: [
      'How turnaround, response and waiting time are defined',
      'Why FCFS creates convoys, and how SJF and STCF beat it',
      'What Round Robin and MLFQ trade away for responsiveness or fairness',
    ],
    takeaways: [
      'Throughput and turnaround reward finishing jobs; response time rewards starting them quickly.',
      'Shortest-job policies minimise average turnaround but need burst estimates and risk starving long jobs.',
      'Every policy and every quantum is a trade-off; context-switch overhead sets the floor on how fine-grained scheduling can be.',
    ],
    quiz: {
      q: 'Your server alternates between a few 200 ms batch jobs and many 5 ms interactive requests. Users complain about lag, but batch throughput is fine. Which change most directly targets response time?',
      options: [
        'Replace Round Robin with a larger quantum.',
        'Use Round Robin or MLFQ so short arrivals get CPU quickly instead of waiting behind the batch job.',
        'Increase the context-switch overhead so fewer switches happen.',
        'Always run the job with the earliest arrival first.',
      ],
      answer: 1,
      explain: 'Response time measures time to first run. Round Robin and MLFQ let newcomers run soon; FCFS queues them behind the long batch job, causing the convoy effect.',
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // Module 02 · Virtual memory
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'address-translation',
    module: 2,
    title: 'Why Virtual Memory',
    subtitle: 'Every program wants its own memory starting at zero. Virtual memory is the machinery that makes that comfortable lie safe and fast.',
    minutes: 9,
    steps: [
      step(
        'Three problems',
        'One address, many owners',
        "Every program would like its own memory starting at address zero, with room to grow and no neighbour peeking. Physical RAM offers none of that: it is a flat shared resource with no idea which process owns which byte. Virtual memory solves three problems at once: isolation, relocation, and sparse use of memory.",
        {
          kind: 'layers',
          split: {
            left: {
              title: 'Process P1 sees',
              kicker: 'virtual addresses',
              tone: 'accent',
              items: [
                { label: '0x00400000', detail: 'code → frame 12', icon: 'code', tone: 'accent' },
                { label: '0x00600000', detail: 'heap → frame 19', icon: 'heap' },
                { label: '0x7ffd0000', detail: 'stack → frame 41', icon: 'stack' },
              ],
            },
            right: {
              title: 'Process P2 sees',
              kicker: 'the same addresses, different frames',
              tone: 'good',
              items: [
                { label: '0x00400000', detail: 'code → frame 27', icon: 'code', tone: 'good' },
                { label: '0x00600000', detail: 'heap → frame 33', icon: 'heap' },
                { label: '0x7ffd0000', detail: 'stack → frame 8', icon: 'stack' },
              ],
            },
          },
          caption: 'Both processes can hold a pointer to 0x00400000 and never touch each other’s data.',
        },
        remember('Virtual memory gives each process its own named range of addresses, then uses hardware to map those names to real frames.'),
      ),
      step(
        'Base & bounds',
        'Base and bounds: two registers',
        "The simplest translation uses two registers. The hardware adds a base to every virtual address, then compares the result with a bounds limit; a larger address traps to the kernel. That is one addition and one comparison per access. It relocates a process anywhere in RAM, but sharing a region with another process is awkward.",
        {
          kind: 'path',
          nodes: [
            { label: 'Virtual address', detail: 'An offset chosen by the compiler.', state: 'done' },
            { label: '+ base', detail: 'One addition gives a physical address.', state: 'active', badge: 'ALU' },
            { label: 'compare limit', detail: 'Is offset < bounds? One comparison.', state: 'active', badge: 'check' },
            { label: 'Physical memory', detail: 'Access proceeds if the check passes.', state: 'done' },
          ],
          callouts: [
            { label: 'Too large', text: 'The compare fails and the CPU traps; the kernel usually terminates the process.' },
            { label: 'Cost', text: 'One add and one compare for the whole address space — almost free.' },
            { label: 'Limitation', text: 'The address space must be contiguous, and a shared region cannot be carved out.' },
          ],
          caption: 'Relocation without a page table: fast, coarse, and hard to share.',
        },
        tradeoff('Base and bounds are cheap and fast, but the whole address space must be contiguous and cannot be shared piecemeal.'),
      ),
      step(
        'Segmentation',
        'Segmentation: meaningful chunks',
        "Segmentation gives each logical piece of a program its own base and limit pair: code, heap and stack. The hardware picks the segment, adds that segment’s base and checks its limit. The process gains finer protection and sharing, since code can be shared read-only while heaps stay private. The catch is external fragmentation: variable-sized segments leave awkward holes.",
        {
          kind: 'memmap',
          regions: [
            { addr: '0x0000_4000', label: 'code segment', detail: 'limit 0x2000 · read + execute', tag: 'RX', tone: 'code', size: 1 },
            { addr: '0x0000_9000', label: 'heap segment', detail: 'limit 0x5000 · read + write', tag: 'RW', tone: 'heap', grows: 'up', size: 1.5 },
            { addr: '0x0000_7F00', label: 'stack segment', detail: 'limit 0x3000 · read + write', tag: 'RW', tone: 'stack', grows: 'down', size: 1.2 },
          ],
          caption: 'Three segments, three base/limit pairs. Physical placement is now flexible within each segment.',
        },
        remember('Segmentation is visible to the programmer: an address is a (segment, offset) pair. Paging will make placement invisible.'),
      ),
      step(
        'Paging',
        'Paging: fixed-size pieces',
        "Paging cuts the virtual address space into fixed-size pages and physical RAM into the same-size frames. A 32-bit address with 4 KB pages splits into a 20-bit virtual page number and a 12-bit offset. The offset passes through unchanged; only the page number is translated. There is no external fragmentation, and pages can sit anywhere in RAM.",
        {
          kind: 'addr',
          bits: 32,
          fields: [
            { label: 'Virtual page number', bits: 20, tone: 'accent' },
            { label: 'Offset', bits: 12, tone: 'neutral' },
          ],
          example: {
            chips: [
              { label: 'virtual address', value: '0x00403ABC' },
              { label: 'VPN', value: '0x00403', tone: 'accent' },
              { label: 'offset', value: '0xABC', tone: 'neutral' },
              { label: 'PFN', value: '0x0001A', tone: 'good' },
              { label: 'physical', value: '0x1AABC', tone: 'good' },
            ],
            formula: 'PA = PFN × 4096 + offset   ·   offset = VA & 0xFFF',
          },
          caption: '4 KB pages: 12 offset bits, 20 VPN bits on a 32-bit machine.',
        },
        remember('Pages are virtual and frames are physical. They share a size (commonly 4 KB), not an address.'),
      ),
      step(
        'Translation cost',
        'Translation is not free',
        "Every memory reference now needs a translation, so hardware adds a translation lookaside buffer and a page-table walker. A TLB hit is nearly free; a miss means loading page-table entries from memory before the real load can finish. A flat table for a 32-bit space would need a million entries per process, so real systems use multi-level tables.",
        {
          kind: 'cost',
          items: [
            { label: 'Plain load, no translation', value: '1 memory access', pct: 25, note: 'The baseline: fetch the data.' },
            { label: 'TLB hit', value: '1 access + ~1 cycle', pct: 30, note: 'The common case; the translation is cached.', tone: 'good' },
            { label: 'Two-level walk, TLB miss', value: '2 PTE loads + data', pct: 65, note: 'Read directory, then page table, then the byte.' },
            { label: 'Four-level walk, all misses', value: '4 PTE loads + data', pct: 100, note: 'Each level points to the next table.', tone: 'warn' },
          ],
          caption: 'Relative cost, illustrative and not to scale. CPU caches hide much of the walk in practice.',
        },
        tradeoff('The translation is an extra lookup on every access; the TLB and CPU caches exist to make that lookup disappear most of the time.'),
      ),
      step(
        'The bill',
        'What virtual memory buys',
        "Virtual memory buys three things: isolation, because one process cannot name another’s frames; relocation, because any page can live in any frame; and sparse use, because untouched pages need no physical memory. The bill is a translation on every access, page tables to store mappings, and kernel machinery for faults. That is why translation is cached in hardware.",
        {
          kind: 'kv',
          rows: [
            { k: 'Isolation', v: 'A wrong pointer cannot reach another process’s frames', note: 'The MMU checks every access against this process’s table.', tone: 'good' },
            { k: 'Relocation', v: 'Any virtual page can map to any physical frame', note: 'The kernel can move pages without changing a single user pointer.' },
            { k: 'Sparse use', v: 'Reserve address space without reserving RAM', note: 'A huge, mostly untouched mapping costs page-table entries, not frames.' },
            { k: 'The bill', v: 'Translation per access + page-table memory + fault handling', note: 'Hardware caching hides most of the time cost.', tone: 'warn' },
          ],
          caption: 'Virtual memory is a trade: safety and flexibility in exchange for a layer of indirection.',
        },
        remember('Virtual memory buys safety and flexibility at the price of a translation step on every access.'),
      ),
    ],
    learn: [
      'The three problems virtual memory solves: isolation, relocation and sparse use',
      'How base/bounds and segmentation work, and where each breaks down',
      'Why fixed-size pages win and why translation needs caching',
    ],
    takeaways: [
      'Virtual addresses are per-process names; physical frames are the real storage behind them.',
      'Base/bounds is one add and one compare; segmentation adds structure; paging adds flexibility and becomes the standard.',
      'Translation is an extra lookup on every memory access, so CPUs cache it in the TLB and walk multi-level tables only on a miss.',
    ],
    quiz: {
      q: 'A 32-bit system uses 4 KB pages. How many bits of a virtual address select the byte inside a page, and how many identify the page?',
      options: [
        '10 offset bits and 22 VPN bits',
        '12 offset bits and 20 VPN bits',
        '16 offset bits and 16 VPN bits',
        '20 offset bits and 12 VPN bits',
      ],
      answer: 1,
      explain: '4 KB is 2^12 bytes, so the low 12 bits are the offset and the remaining 32 − 12 = 20 bits are the virtual page number.',
    },
  },

  {
    id: 'paging',
    module: 2,
    title: 'Page Tables & the TLB',
    subtitle: 'A page table is a map. Multi-level tables keep it small; the TLB keeps it out of the way.',
    minutes: 10,
    steps: [
      step(
        'One table per process',
        'One table per process',
        "For each process the kernel keeps a page table: an array indexed by virtual page number whose entries hold physical frame numbers. With 4 KB pages, a 32-bit virtual address has a 20-bit VPN, so a flat table has 2^20 entries — 4 MB if each PTE is 4 bytes. Most processes leave most of that space unused.",
        {
          kind: 'pagetable',
          rows: [
            { vpn: '0x00000', pfn: '0x0001A', flags: ['V', 'R', 'A'], state: 'normal' },
            { vpn: '0x00001', pfn: '0x0002C', flags: ['V', 'W', 'A'], state: 'normal' },
            { vpn: '0x00002', pfn: '0x0007F', flags: ['V', 'R', 'A'], state: 'active' },
            { vpn: '0x00003', pfn: '—', flags: ['not present'], state: 'empty' },
          ],
          caption: 'A tiny slice of a page table: VPN in, PFN plus flags out.',
        },
        remember('A page table is per-process state. Two processes mapping the same virtual page usually get completely different frames.'),
      ),
      step(
        'PTE fields',
        'What a PTE records',
        "A PTE packs a frame number together with control bits. Present says whether the mapping is usable. Writable controls writes; a read-only code page traps if written. Dirty records that the page was modified and must be written back before eviction. Accessed helps replacement policies. User/supervisor and no-execute bits close the set on x86-64.",
        {
          kind: 'kv',
          rows: [
            { k: 'Present (V)', v: '1 = translation is valid', note: '0 triggers a page fault, which may just mean “load me”.', tone: 'accent' },
            { k: 'Writable (W)', v: '1 = writes allowed', note: 'A write to a read-only page faults; this is how COW and code protection work.' },
            { k: 'Dirty (D)', v: '1 = page has been modified', note: 'Set by hardware; the kernel must write the page back before evicting it.' },
            { k: 'Accessed (A)', v: '1 = page has been read or written', note: 'Set by hardware; a coarse hint for Clock, LRU approximations and page reclaim.' },
            { k: 'User / Supervisor (U)', v: 'Who may touch the page', note: 'User code cannot read kernel pages even though they are mapped.' },
            { k: 'No-execute (NX)', v: 'Instruction fetch forbidden', note: 'Marks data, heap and stack pages non-executable.' },
          ],
          caption: 'Common PTE flags. Hardware updates Present/Accessed/Dirty on the hot path.',
        },
        tradeoff('Control bits let one mapping express protection, sharing and bookkeeping, but every bit must be checked or maintained on the hardware’s memory path.'),
      ),
      step(
        'Two-level',
        'A 32-bit two-level walk',
        "A two-level table fixes the size problem. The top 10 bits of the VPN index a page directory; that entry points to a second-level table indexed by the next 10 bits. Only tables for regions the process uses need to exist. A 32-bit address splits into 10 bits, 10 bits and a 12-bit offset, so each table covers 4 MB and holds 1024 entries.",
        {
          kind: 'addr',
          bits: 32,
          fields: [
            { label: 'Page directory index', bits: 10, tone: 'accent' },
            { label: 'Page table index', bits: 10, tone: 'good' },
            { label: 'Offset', bits: 12, tone: 'neutral' },
          ],
          example: {
            chips: [
              { label: 'VA', value: '0x00403ABC' },
              { label: 'directory index', value: '0x001', tone: 'accent' },
              { label: 'table index', value: '0x003', tone: 'good' },
              { label: 'offset', value: '0xABC' },
            ],
            formula: 'directory = VA >> 22   ·   table = (VA >> 12) & 0x3FF   ·   offset = VA & 0xFFF',
          },
          caption: 'Two levels: the first table points at second-level tables. Unused regions need no second-level table at all.',
        },
        remember('Two loads before the data: one for the directory entry, one for the page-table entry. Everything else is the same VPN-to-PFN idea.'),
      ),
      step(
        'Four-level',
        'x86-64 walks four levels',
        "x86-64 uses 48-bit virtual addresses and four 9-bit indices plus a 12-bit offset: PML4, PDPT, PD and PT. Each table is 4 KB with 512 eight-byte entries. The CR3 register holds the physical base of the PML4 for the current process. A full walk without cached entries costs four page-table reads before the actual data access.",
        {
          kind: 'pagetable',
          levels: [
            { label: 'CR3', value: 'PML4 base', note: 'per-process register', state: 'active' },
            { label: 'PML4', value: 'bits 47–39', note: '9 bits → 512 entries', state: 'active' },
            { label: 'PDPT', value: 'bits 38–30', note: '9 bits → 512 entries', state: 'active' },
            { label: 'PD', value: 'bits 29–21', note: '9 bits → 512 entries', state: 'active' },
            { label: 'PT', value: 'bits 20–12', note: '9 bits → 512 entries', state: 'active' },
            { label: 'Frame + offset', value: 'PFN + 12 bits', note: 'the byte you wanted', state: 'good' },
          ],
          result: { tone: 'neutral', text: '48-bit virtual address = 9 + 9 + 9 + 9 index bits + 12 offset bits.' },
          caption: 'Each level adds another table lookup and another chance for a TLB entry to make it unnecessary.',
        },
        remember('Four levels keep each table one 4 KB page and let a process allocate tables only for the address ranges it actually uses.'),
      ),
      step(
        'TLB hit',
        'The TLB: cache the walk',
        "The TLB is a small, fully-associative cache inside the MMU that maps VPNs to PFNs. A hit takes roughly a cycle or two and bypasses the page-table walk entirely. A miss makes the walker read the needed entries and refill the TLB. Typical TLBs hold tens to a few thousand entries, so a large 4 KB footprint misses often unless the workload has locality.",
        {
          kind: 'pagetable',
          tlb: {
            entries: [
              { vpn: '0x00403', pfn: '0x0001A', state: 'hit' },
              { vpn: '0x00404', pfn: '0x0002C', state: 'normal' },
              { vpn: '0x7FFE1', pfn: '0x0007F', state: 'normal' },
              { vpn: '0x7FFE2', pfn: '0x00080', state: 'normal' },
            ],
            lookup: { vpn: '0x00403', result: 'hit', pfn: '0x0001A' },
          },
          rows: [
            { vpn: '0x00403', pfn: '0x0001A', flags: ['V', 'W', 'A'], state: 'hit' },
          ],
          result: { tone: 'good', text: 'TLB hit: VPN 0x00403 → PFN 0x0001A without touching the page table.' },
          caption: 'The page-table entry is still in memory; the TLB simply remembered its answer.',
        },
        remember('A TLB hit is almost free; a miss pays for a walk. Locality is what keeps the average cheap.'),
      ),
      step(
        'Context & size',
        'Context switches and page size',
        "Each process has its own page table, so a context switch must invalidate stale translations or tag them. x86-64 writes CR3, which flushes the TLB unless PCID tags are enabled; ARM uses ASIDs. Page size is another trade-off: 2 MB huge pages cover far more memory per TLB entry and cut a level from the walk, but can waste up to 2 MB per mapping.",
        {
          kind: 'cost',
          items: [
            { label: '4 KB page', value: '1 TLB entry covers 4 KB', pct: 18, note: 'Fine-grained, little waste, four-level walks on x86-64.' },
            { label: '2 MB huge page', value: '1 TLB entry covers 2 MB', pct: 82, note: '512× reach per entry, one fewer level, up to 2 MB internal waste.', tone: 'good' },
            { label: 'TLB reach with 1,024 entries', value: '4 MB vs 2 GB', pct: 100, note: 'Illustrative: reach scales with page size.', tone: 'accent' },
          ],
          caption: 'Bigger pages improve TLB coverage at the cost of coarser allocation and more internal fragmentation.',
        },
        remember('Caching the translation is the only reason paging is fast enough to be the default.'),
      ),
    ],
    learn: [
      'What a page-table entry stores and why each flag exists',
      'How two-level and four-level walks split a virtual address',
      'Why the TLB, PCID/ASID tags and huge pages matter for performance',
    ],
    takeaways: [
      'A page table maps each virtual page number to a physical frame number plus permission and status bits.',
      'Multi-level tables keep the map sparse and small; each level adds a memory lookup on a TLB miss.',
      'The TLB caches translations, so context-switch flushing rules and page size directly shape real-world memory performance.',
    ],
    quiz: {
      q: 'On x86-64 with 4 KB pages, a TLB miss requires a full page-table walk. How many page-table memory reads happen before the data access, and which register starts the walk?',
      options: [
        'Two reads, starting from the stack pointer.',
        'Three reads, starting from the page-directory base in CR3.',
        'Four reads, starting from the PML4 base in CR3.',
        'Five reads, starting from the TLB miss register.',
      ],
      answer: 2,
      explain: 'x86-64 splits the VPN into four 9-bit indices, one per level (PML4, PDPT, PD, PT). CR3 holds the PML4 physical base, so a full miss costs four table reads before the final data access.',
    },
  },

  {
    id: 'page-faults',
    module: 2,
    title: 'Demand Paging & Page Faults',
    subtitle: 'A page fault is not a crash. Most of the time it is the kernel quietly keeping its promise to load a page on first touch.',
    minutes: 9,
    steps: [
      step(
        'Valid bit',
        'Pages that live on disk',
        "A process does not need every page in RAM to start. The page table can mark a page not present, meaning the PTE holds no frame; its contents live in the program file or in swap. The first touch of such a page traps. Demand paging means the kernel loads pages on first use, so a large program starts quickly and only pays for what it touches.",
        {
          kind: 'pagetable',
          rows: [
            { vpn: '0x00000', pfn: '0x00012', flags: ['V', 'R', 'A'], state: 'active' },
            { vpn: '0x00001', pfn: '—', flags: ['not present', 'in file'], state: 'empty' },
            { vpn: '0x00002', pfn: '—', flags: ['not present', 'in swap'], state: 'empty' },
            { vpn: '0x00003', pfn: '—', flags: ['not present', 'never touched'], state: 'empty' },
          ],
          result: { tone: 'accent', text: 'Only page 0 is resident. The other three are promises the kernel has not cashed yet.' },
          caption: '“Not present” is a location hint, not a verdict that the access is illegal.',
        },
        remember('A non-present PTE usually means the page exists in a file or in swap and simply has not been loaded yet.'),
      ),
      step(
        'Anatomy',
        'Anatomy of a page fault',
        "A load to a non-present page reaches the MMU, which raises a page-fault trap. The kernel looks up the faulting address in the process’s memory map, checks permissions, finds the backing store, allocates or evicts a frame, and schedules a disk read. Once the read finishes, it updates the PTE to present and restarts the faulting instruction from the beginning.",
        {
          kind: 'path',
          nodes: [
            { label: 'load instruction', detail: 'Program touches a page.', state: 'done' },
            { label: 'MMU sees V=0', detail: 'Translation fails; saves faulting address.', state: 'active', badge: 'trap' },
            { label: 'kernel handler', detail: 'Find the memory region and check permissions.', state: 'active' },
            { label: 'find a frame', detail: 'Use a free frame, or evict a victim.', state: 'pending' },
            { label: 'disk read', detail: 'Process sleeps while the page is fetched.', state: 'pending', badge: 'slow' },
            { label: 'update PTE', detail: 'Install frame, set V=1 and flags.', state: 'pending' },
            { label: 'retry instruction', detail: 'The same load now translates and succeeds.', state: 'good' },
          ],
          callouts: [
            { label: 'Retry, not resume', text: 'The faulting instruction starts over from the top once the PTE is valid.' },
            { label: 'Bad address', text: 'If no region permits the access, the kernel sends SIGSEGV instead of loading anything.' },
            { label: 'Hidden cost', text: 'The program cannot tell a fault happened — except by the clock.' },
          ],
          caption: 'From the CPU’s point of view, a page fault is a detour that ends with the instruction running again.',
        },
        remember('The faulting instruction is retried, not resumed halfway. By the time it runs again, the translation exists.'),
      ),
      step(
        'A concrete fault',
        'Step by step: a fault on page 2',
        "Concretely: the program reads virtual address 0x00002010, which is page 2 at offset 0x10. Its PTE is not present, so the kernel loads page 2 into free frame 7, updates the PTE to present with frame 7, and returns. The load runs again, now translating to physical address 0x7010. The visible effect is one very slow instruction.",
        {
          kind: 'frames',
          access: { page: '2', result: 'miss' },
          frames: [
            { page: '0', badge: 'frame 4', state: 'normal' },
            { page: '1', badge: 'frame 6', state: 'normal' },
            { page: '2', badge: 'frame 7', state: 'new' },
          ],
          counters: { faults: 1, hits: 0, accesses: 1 },
          caption: 'After the fault: page 2 occupies frame 7, the PTE says present, and VA 0x2010 → PA 0x7010.',
        },
        tradeoff('A fault buys the ability to start with less memory, but the first touch of each page pays a kernel round trip — and possibly a disk read.'),
      ),
      step(
        'Minor vs major',
        'Minor faults and major faults',
        "A minor fault can be fixed without I/O: the page is already in RAM, perhaps in the page cache or mapped by another process, and the kernel only has to install a PTE. A major fault needs a disk or SSD read and can take milliseconds — roughly a thousand times longer. An invalid address is neither: it raises SIGSEGV. Linux exposes counters in /proc/vmstat.",
        {
          kind: 'kv',
          rows: [
            { k: 'Minor fault', v: 'Page is in RAM; install a PTE', note: 'No device I/O. Microseconds. Shared libraries and page-cache hits often land here.', tone: 'good' },
            { k: 'Major fault', v: 'Page must be read from disk or SSD', note: 'Milliseconds. The process sleeps and the scheduler runs someone else.', tone: 'warn' },
            { k: 'Invalid access', v: 'No mapping, or permission denied', note: 'Not a fault to fix: deliver SIGSEGV or kill the process.', tone: 'bad' },
            { k: 'Page cache', v: 'File pages kept in free RAM', note: 'A major fault can become a minor one if another process already read the page.' },
            { k: 'Swap', v: 'Anonymous pages stored on disk', note: 'Evicted heap or stack pages live here until touched again.' },
          ],
          caption: 'Same trap, very different work behind it.',
        },
        remember('Minor fault: fix the map. Major fault: fetch the data. Invalid access: signal the process.'),
      ),
      step(
        'Eviction',
        'When RAM is full',
        "If RAM is full, the kernel must evict a resident page to make room. A clean page can simply be dropped, since its backing file still has a copy. A dirty page must be written back first, which adds I/O. The kernel prefers clean pages and chooses among candidates with a replacement policy such as LRU or Clock.",
        {
          kind: 'frames',
          access: { page: '5', result: 'miss', evicted: '2' },
          frames: [
            { page: '0', badge: 'frame 0 · clean', state: 'normal' },
            { page: '2', badge: 'frame 1 · clean, LRU', state: 'evict' },
            { page: '3', badge: 'frame 2 · dirty', state: 'normal' },
            { page: '4', badge: 'frame 3 · clean', state: 'normal' },
          ],
          counters: { faults: 5, hits: 3, accesses: 8 },
          caption: 'A fifth page arrives with four frames full. Page 2 is clean and least recently used, so it is dropped and frame 1 is reused.',
        },
        tradeoff('Evicting a clean page is cheap; evicting a dirty one adds a write-back. Replacement policy and write-back policy are separate costs.'),
      ),
      step(
        'Swap & laziness',
        'Swap and the price of lazy',
        "Anonymous pages with no file behind them, like a heap or stack, go to swap when evicted. Swap turns RAM pressure into disk I/O; if the working set no longer fits, the system thrashes, spending most of its time faulting. Lazy loading trades faults for lower memory use and faster start-up. It is a good deal while faults are rare.",
        {
          kind: 'cost',
          items: [
            { label: 'Start-up pages loaded', value: 'only what is touched', pct: 25, note: 'A large binary can start without reading all of itself.', tone: 'good' },
            { label: 'Idle memory per process', value: 'small', pct: 25, note: 'Untouched virtual pages consume no frames.' },
            { label: 'Minor fault', value: '~1–10 µs (illustrative)', pct: 38, note: 'No device I/O; mostly kernel bookkeeping.' },
            { label: 'Major fault, SSD', value: '~0.1–1 ms (illustrative)', pct: 70, note: 'The process sleeps; the page cache may already help.', tone: 'warn' },
            { label: 'Major fault, HDD / swap', value: '~5–10 ms (illustrative)', pct: 100, note: 'Seek plus transfer; thousands of minor faults fit inside one.', tone: 'bad' },
          ],
          caption: 'Illustrative orders of magnitude. Real numbers depend on device, cache state and workload.',
        },
        remember('Lazy loading trades a fault for less memory and faster start-up; it stops being a bargain when faults dominate.'),
      ),
    ],
    learn: [
      'What a not-present PTE means and when it is legal',
      'The exact sequence of a page fault, including the instruction retry',
      'How minor faults, major faults and invalid accesses differ',
    ],
    takeaways: [
      'Demand paging loads pages on first touch and lets untouched virtual memory cost nothing in RAM.',
      'A page fault traps to the kernel, which either loads the page and retries the instruction or signals a fault to the process.',
      'Minor faults fix a mapping; major faults wait on a device; swap is the price of evicting anonymous pages.',
    ],
    quiz: {
      q: 'A process touches a page whose PTE is not present. The kernel finds the page already in RAM in the page cache. What kind of fault is this?',
      options: [
        'A major fault, because the PTE was missing.',
        'A minor fault, because no disk I/O is needed — the kernel only has to install the mapping.',
        'An invalid access, because not-present always means SIGSEGV.',
        'A TLB shootdown.',
      ],
      answer: 1,
      explain: 'Minor versus major is about whether device I/O is needed, not whether the PTE was present. If the page is already in RAM, the kernel just builds the PTE (and may still need to copy data for a COW page), so no disk read is required.',
    },
  },

  {
    id: 'page-replacement',
    module: 2,
    title: 'Which Page to Evict?',
    subtitle: 'When RAM is full, every miss forces a choice. Policies guess the future from the past — and sometimes more memory makes things worse.',
    minutes: 11,
    steps: [
      step(
        'The problem',
        'The replacement problem',
        "When every frame is occupied and a new page is needed, a replacement policy chooses a victim. The goal is to minimise future faults. The catch is that the future is unknown; a policy can only use history, hints such as a reference bit, or, for OPT, impossible foresight. Policies differ in bookkeeping cost and in how well they predict what is about to be used.",
        {
          kind: 'frames',
          access: { page: '4', result: 'miss', evicted: '?' },
          frames: [
            { page: '1', state: 'normal' },
            { page: '2', state: 'normal' },
            { page: '3', state: 'evict', badge: 'victim?' },
            { page: '1', state: 'normal', badge: 'recent' },
          ],
          caption: 'Frames are full and page 4 arrives. Which resident page should go?',
        },
        tradeoff('Every replacement policy trades implementation cost against prediction quality; perfect prediction is not available online.'),
      ),
      step(
        'FIFO & Belady',
        "FIFO and Belady's anomaly",
        "FIFO keeps pages in load order and evicts the oldest. On the string 1,2,3,4,1,2,5,1,2,3,4,5 with three frames it takes 9 faults; with four frames it takes 10. More memory made it worse — Belady’s anomaly. FIFO ignores reuse, so a hot page loaded early is evicted before a cold page loaded later.",
        {
          kind: 'frames',
          groups: [
            { label: 'FIFO · 3 frames', frames: [ { page: '5' }, { page: '3' }, { page: '4' } ], meta: '9 faults', tone: 'good' },
            { label: 'FIFO · 4 frames', frames: [ { page: '2' }, { page: '3' }, { page: '4' }, { page: '5' } ], meta: '10 faults', tone: 'bad' },
          ],
          caption: 'Same reference string, more memory, one extra fault. FIFO’s resident set with 3 frames is not a subset of its set with 4 frames.',
        },
        remember('Belady’s anomaly: FIFO can take more faults when given more frames because its eviction order does not have the stack property.'),
      ),
      step(
        'LRU',
        'LRU: evict the least recent',
        "LRU evicts the page whose most recent use is furthest back. On 1,2,3,1,4 with three frames, the hit on 1 refreshes it, so page 2 is evicted rather than page 1. LRU is expensive to implement exactly: a list plus a hash map gives O(1) updates, or hardware can approximate it with reference bits. It has the stack property: more frames never increase faults.",
        {
          kind: 'frames',
          access: { page: '4', result: 'miss', evicted: '2' },
          frames: [
            { page: '1', badge: 'hit recently', state: 'hit' },
            { page: '2', badge: 'oldest use', state: 'evict' },
            { page: '3', badge: 'used before 1', state: 'normal' },
          ],
          queue: ['recency: 3 (older) → 1 (newer)'],
          caption: 'After 1, 2, 3, 1, the next miss on 4 evicts page 2, not page 1.',
        },
        remember('Stack property: the pages LRU keeps with N frames are always a subset of the pages it keeps with N+1 frames, so faults can only fall as frames grow.'),
      ),
      step(
        'Clock',
        'Clock: a second chance',
        "Exact LRU is too costly for every memory access, so Clock approximates it. Each frame carries one reference bit. A hit sets the bit to 1; on a miss, a hand scans circularly: a 1 becomes 0 and earns a second chance, and the first 0 is evicted. One pass is cheap; pages that keep getting used keep getting second chances.",
        {
          kind: 'frames',
          access: { page: '4', result: 'miss', evicted: '2' },
          frames: [
            { page: '1', badge: 'R=1', state: 'normal' },
            { page: '2', badge: 'R=0 · hand', state: 'evict' },
            { page: '3', badge: 'R=1', state: 'normal' },
          ],
          queue: ['hand moves → slot 3'],
          caption: 'Clock with three frames and the hand at slot 2. R=0, so page 4 takes slot 2 and the hand advances.',
        },
        tradeoff('Clock buys lower bookkeeping cost than LRU at the price of coarser information: one bit says recently used, not how recently.'),
      ),
      step(
        'OPT & dirty',
        'OPT, and the dirty bit',
        "OPT evicts the resident page whose next use is furthest in the future. It produces the fewest possible faults for a given string and frame count, so it is used as an offline yardstick, not a real policy. A dirty bit adds another consideration: evicting a modified page requires a write-back, so a clean victim is cheaper when predictions are close.",
        {
          kind: 'kv',
          rows: [
            { k: 'OPT', v: 'Evict the page whose next use is furthest away', note: 'Belady’s MIN. The offline lower bound; needs the future.', tone: 'accent' },
            { k: 'Dirty bit = 1', v: 'Page was modified; write it back before reuse', note: 'Adds a device write to the cost of the eviction.', tone: 'warn' },
            { k: 'Dirty bit = 0', v: 'Backing file already has the current copy', note: 'The frame can be dropped immediately.', tone: 'good' },
            { k: 'Cost-aware choice', v: 'A clean page with a slightly nearer next use can beat a dirty one', note: 'Real kernels weigh I/O, not just fault counts.' },
          ],
          caption: 'OPT tells you the best possible fault count. A real kernel also cares what each eviction costs.',
        },
        tradeoff('OPT shows what perfect prediction is worth; real policies pay for guessing, and a dirty eviction can cost more than a slightly worse victim choice.'),
      ),
      step(
        'Thrashing',
        'Working sets and thrashing',
        "A process’s working set is the set of pages it is actively using. If the sum of working sets fits in RAM, faults are rare. If it does not, pages get evicted before they are reused, so the next access faults again; the system thrashes and useful CPU work collapses. Adding a few frames helps until the working set fits — beyond that, more frames no longer speed things up.",
        {
          kind: 'cost',
          items: [
            { label: 'Working set fits (5 pages in 8 frames)', value: '~85% useful CPU', pct: 85, note: 'Pages survive long enough to be reused.', tone: 'good' },
            { label: 'One page short (5 pages in 4 frames)', value: '~20% useful CPU', pct: 20, note: 'Evicted pages are touched again immediately; faults dominate.', tone: 'bad' },
            { label: 'Extra frames (8 pages in 12 frames)', value: '~85% useful CPU', pct: 85, note: 'Past the knee, more memory adds no speed.', tone: 'neutral' },
          ],
          caption: 'Illustrative. The knee is where the working set stops fitting; beyond it, extra frames buy nothing.',
        },
        remember('Replacement policy trades implementation cost against how well it predicts the future. When the working set does not fit, no policy can avoid thrashing.'),
      ),
    ],
    learn: [
      'Why page replacement is a prediction problem with a cost',
      'How FIFO, LRU, Clock and OPT differ, and why Belady’s anomaly happens',
      'What working sets and thrashing imply about adding RAM',
    ],
    takeaways: [
      'FIFO is simple and can exhibit Belady’s anomaly; LRU has the stack property but needs real bookkeeping.',
      'Clock approximates LRU with reference bits, while OPT is an offline lower bound rather than a deployable policy.',
      'Dirty pages cost extra to evict, and once the working set does not fit, more frames stop helping.',
    ],
    quiz: {
      q: 'On the reference string 1,2,3,4,1,2,5,1,2,3,4,5, FIFO records 9 faults with 3 frames and 10 faults with 4 frames. What does this demonstrate?',
      options: [
        'The stack property of LRU.',
        'Belady’s anomaly: FIFO can fault more when given more frames.',
        'That OPT is not optimal for this string.',
        'That the TLB has overflowed.',
      ],
      answer: 1,
      explain: 'FIFO’s resident set with 3 frames is not a subset of its 4-frame resident set, so adding a frame changes the eviction order and can increase faults. LRU and OPT do not show this anomaly.',
    },
  },

  {
    id: 'allocator',
    module: 2,
    title: 'Heap, Stack, and malloc',
    subtitle: 'malloc looks like a simple function call. Under it sit virtual addresses, block headers, free lists and a lifetime problem waiting to happen.',
    minutes: 10,
    steps: [
      step(
        'Address layout',
        'Inside one address space',
        "A process’s address space has a conventional layout. Text and read-only data sit low; writable data and BSS follow; the heap grows upward from there. Shared libraries and large allocations appear in an mmap region, and the stack starts near the top and grows downward. The kernel occupies the top of every address space but is inaccessible from user mode.",
        {
          kind: 'memmap',
          regions: [
            { addr: '0x0040_0000', label: 'text', detail: 'executable code', tag: 'R-X', tone: 'code', size: 0.9 },
            { addr: '0x0040_4000', label: 'data / bss', detail: 'initialised and zero-filled globals', tag: 'RW-', tone: 'data', size: 0.7 },
            { addr: '0x0060_0000', label: 'heap', detail: 'malloc grows upward', tag: 'RW-', tone: 'heap', grows: 'up', size: 1.3 },
            { addr: '0x7f00_0000', label: 'mmap region', detail: 'shared libraries, large allocations, thread stacks', tag: 'RW-', tone: 'mmap', size: 1.2 },
            { addr: '0x7fff_0000', label: 'stack', detail: 'locals and call frames grow downward', tag: 'RW-', tone: 'stack', grows: 'down', size: 1 },
            { addr: '0xffff_8000', label: 'kernel', detail: 'mapped, privileged, hidden', tag: '---', tone: 'kernel', size: 0.5 },
          ],
          caption: 'The heap and stack grow toward each other through the gap occupied by the mmap region.',
        },
        remember('The heap is not a special kind of memory: it is just pages in the process’s address space that malloc manages.'),
      ),
      step(
        'Pointers',
        'Pointers are virtual addresses',
        "A pointer holds a virtual address, not a physical one. Two processes can both print 0x7f3a2c001234 and touch completely different frames. Inside one process the hardware translates the address using the page table; an unmapped page faults. This is why a pointer written to a file or sent over a socket is meaningless to another process.",
        {
          kind: 'addr',
          bits: 48,
          fields: [
            { label: 'VPN', bits: 36, tone: 'accent' },
            { label: 'Offset', bits: 12, tone: 'neutral' },
          ],
          example: {
            chips: [
              { label: 'pointer (VA)', value: '0x00007f3a2c001234' },
              { label: 'VPN', value: '0x7f3a2c001', tone: 'accent' },
              { label: 'offset', value: '0x234' },
              { label: 'PFN', value: '0x2b1c4', tone: 'good' },
              { label: 'physical', value: '0x2b1c4234', tone: 'good' },
            ],
            formula: 'the same pointer value can translate to a different frame in every process',
          },
          caption: 'A 48-bit virtual address split into a 36-bit page number and a 12-bit offset.',
        },
        remember('A pointer is an index into one process’s virtual address space. Sharing the value is not sharing the memory.'),
      ),
      step(
        'Block format',
        'The shape of a malloc block',
        "malloc does not ask the kernel for every small object. It carves them out of larger heap chunks it already owns. Each block carries a header with its size and whether it is free; low bits of the size field are often borrowed as flags because sizes are aligned. Free blocks are linked into a free list, and your pointer points just past the header.",
        {
          kind: 'freelist',
          blocks: [
            { addr: '0x1000', size: 32, state: 'used', header: 'hdr: 32 B · used', label: 'your 24-byte object' },
            { addr: '0x1020', size: 32, state: 'used', header: 'hdr: 32 B · used', label: 'another object' },
            { addr: '0x1040', size: 96, state: 'free', header: 'hdr: 96 B · free', label: 'free-list node' },
          ],
          links: [
            { from: 'free list head', to: '0x1040', label: 'next free block' },
            { from: 'pointer returned to you', to: 'header + 16', label: 'user data starts here' },
          ],
          caption: 'Illustrative layout: header first, payload second. The free list threads through free blocks.',
        },
        remember('free(ptr) gets only a pointer; the header immediately before it tells malloc the block’s size and state.'),
      ),
      step(
        'Fit & split',
        'First fit, best fit, split',
        "To satisfy a request, malloc searches the free list. First fit takes the first block large enough; best fit scans all and takes the tightest, which can leave many tiny leftovers. If the chosen block is much larger than needed, it is split: the front part is returned and the remainder stays free. glibc’s default is first fit with bins grouped by size class.",
        {
          kind: 'freelist',
          blocks: [
            { addr: '0x1000', size: 32, state: 'used', header: 'used · 32 B', label: 'existing object' },
            { addr: '0x1020', size: 24, state: 'new', header: 'split · 24 B used', label: 'malloc(16) + header' },
            { addr: '0x1038', size: 40, state: 'split', header: 'split · 40 B free', label: 'remainder → free list' },
            { addr: '0x1060', size: 48, state: 'used', header: 'used · 48 B', label: 'existing object' },
            { addr: '0x1090', size: 96, state: 'free', header: 'free · 96 B', label: 'free-list node' },
          ],
          links: [{ from: 'request', to: '16 B payload', label: 'fits inside the 64-byte free block (sizes illustrative)' }],
          caption: 'Before: used 32, free 64, used 48, free 96. After: the 64-byte free block is split into 24 used and 40 free.',
        },
        tradeoff('First fit is fast but can litter the front of the list; best fit packs tighter but scans more and can create tiny unusable fragments.'),
      ),
      step(
        'Coalescing',
        'Coalescing and fragmentation',
        "When neighbours are freed, the allocator coalesces them into one larger block, usually checking the next block and walking backward from the header. Otherwise the heap fills with small free holes. Internal fragmentation is waste inside an allocated block from rounding up to alignment or size class. External fragmentation is free memory that exists but is scattered in pieces too small for the next request.",
        {
          kind: 'freelist',
          blocks: [
            { addr: '0x2000', size: 32, state: 'used', header: 'used · 32 B', label: 'still allocated' },
            { addr: '0x2020', size: 80, state: 'coalesced', header: 'was 48 + 32 → 80 B', label: 'one free block, linked once' },
            { addr: '0x2070', size: 64, state: 'used', header: 'used · 64 B', label: 'still allocated' },
          ],
          links: [{ from: 'free list', to: '0x2020', label: 'two neighbours became one node' }],
          caption: 'After coalescing, the 48-byte and 32-byte holes are a single 80-byte block in the free list.',
        },
        remember('Fragmentation is not lost memory. It is memory that is free but in the wrong shape; internal waste is inside a block, external waste is between blocks.'),
      ),
      step(
        'brk, mmap, lifetimes',
        'brk, mmap, and lifetimes',
        "Small allocations come from the heap, which malloc extends with brk. Large requests, often above an adaptive threshold around 128 KB in glibc, get their own mmap region and are returned with munmap when freed. Releasing many small blocks back to the OS is harder. Most heap bugs are lifetime bugs: use-after-free, double-free and leaks, not arithmetic errors.",
        {
          kind: 'kv',
          rows: [
            { k: 'Small allocation', v: 'Carved from the brk heap', note: 'Fast; stays in the process even after free so it can be reused.', tone: 'good' },
            { k: 'Large allocation', v: 'Usually a dedicated mmap region', note: 'glibc threshold is adaptive; examples start around 128 KB. munmap returns pages.' },
            { k: 'free()', v: 'Coalesces and caches; not always returned to the OS', note: 'Resident memory can stay high while the allocator holds reusable chunks.' },
            { k: 'Use-after-free', v: 'Reading or writing memory after free()', note: 'The block may already belong to someone else.', tone: 'bad' },
            { k: 'Double-free / leak', v: 'Freeing twice corrupts the free list; forgetting to free grows the heap', note: 'Both are lifetime mistakes, not pointer arithmetic.', tone: 'warn' },
          ],
          caption: 'malloc manages lifetimes; the kernel only sees brk and mmap calls.',
        },
        remember('Allocators trade speed for fragmentation; most heap bugs are address-lifetime bugs, not arithmetic mistakes.'),
      ),
    ],
    learn: [
      'How a process address space is laid out around the heap and stack',
      'What a malloc block header, free list, split and coalesce actually do',
      'Why large allocations use mmap and why lifetime bugs dominate heap failures',
    ],
    takeaways: [
      'Pointers are virtual addresses owned by one process; the allocator hands out blocks carved from pages it already has.',
      'Headers and a free list let malloc find, split and coalesce blocks; fragmentation is the cost of speed.',
      'brk grows the heap for small objects, mmap serves large ones, and most heap bugs are lifetime bugs.',
    ],
    quiz: {
      q: 'A 16-byte allocation is rounded up to a 32-byte block inside a size class. The unused 16 bytes are never usable by another allocation while the block is live. What is this called?',
      options: [
        'External fragmentation',
        'Internal fragmentation',
        'Coalescing',
        'Copy-on-write',
      ],
      answer: 1,
      explain: 'Wasted space inside an allocated block is internal fragmentation. External fragmentation is free memory scattered between allocated blocks in pieces too small for a request.',
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // Module 03 · Concurrency
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'threads-and-races',
    module: 3,
    title: 'Threads, Interleavings, Races',
    subtitle: 'Two threads, one counter, and a result that depends on the scheduler. This is where concurrent programming gets interesting.',
    minutes: 9,
    steps: [
      step(
        'Thread ownership',
        'What a thread owns',
        "A process can contain several threads. They share the code, global variables, heap, open files and address space, so communication is just a memory read. Each thread has its own registers, program counter, stack and thread-local storage. Context switching between threads is cheaper than between processes because the page table and TLB stay valid.",
        {
          kind: 'layers',
          split: {
            left: {
              title: 'Shared by all threads',
              kicker: 'one copy per process',
              tone: 'accent',
              items: [
                { label: 'code', detail: 'the same instructions', icon: 'code', tone: 'accent' },
                { label: 'globals', detail: 'any thread can read or write', icon: 'db' },
                { label: 'heap', detail: 'malloc’d objects are visible to all', icon: 'heap' },
                { label: 'open files', detail: 'shared fd table and offsets', icon: 'file' },
              ],
            },
            right: {
              title: 'Private to each thread',
              kicker: 'saved on a thread switch',
              tone: 'good',
              items: [
                { label: 'registers', detail: 'general purpose + condition flags', icon: 'cpu', tone: 'good' },
                { label: 'program counter', detail: 'where this thread is executing', icon: 'cursor' },
                { label: 'stack', detail: 'local variables and return addresses', icon: 'stack' },
                { label: 'TLS', detail: 'thread-local storage', icon: 'shield' },
              ],
            },
          },
          caption: 'Threads share the address space; each keeps its own execution context.',
        },
        tradeoff('Sharing makes threads cheap to create and communicate with, and makes every shared variable a potential race.'),
      ),
      step(
        'Three steps',
        'One line, three instructions',
        "On a modern CPU, counter++ is not one indivisible operation. It compiles to three steps: load the current value from memory into a register, add one to the register, store the result back. A thread can be preempted between any two instructions, and another thread can run the same three steps on the same variable in the gap.",
        {
          kind: 'annotation',
          title: 'counter++ in the machine',
          lines: [
            { text: 'mov eax, [counter]   ; load', state: 'active', note: 'reads shared memory' },
            { text: 'add eax, 1           ; modify', state: 'active', note: 'works on a private register' },
            { text: 'mov [counter], eax   ; store', state: 'active', note: 'writes shared memory' },
          ],
          annotations: [
            { label: 'Load', text: 'Copies the current value into a per-thread register.' },
            { label: 'Modify', text: 'Computes in the register; nobody else can see this yet.' },
            { label: 'Store', text: 'Writes the result back. Only now does the change become visible.' },
            { label: 'The gap', text: 'A preemption between load and store lets another thread read the stale value.' },
          ],
          caption: 'Three machine steps with two windows where a thread switch can happen.',
        },
        remember('A single C statement is not a single machine step. Atomicity has to be earned.'),
      ),
      step(
        'Lost update',
        'A lost update',
        "Start with counter = 0 and two threads each incrementing once. Interleave T1’s load, then T2’s load: both read 0. Both add one and get 1. T1 stores 1, then T2 stores 1. Two increments happened, yet the final value is 1. This is a lost update: the result depends on the interleaving, so the program is nondeterministic.",
        {
          kind: 'interleave',
          threads: [
            { id: 'T1', label: 'Thread 1', tone: 'a', code: [ { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' } ] },
            { id: 'T2', label: 'Thread 2', tone: 'b', code: [ { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' } ] },
          ],
          order: [
            { thread: 'T1', op: 'load', effect: 'reads 0', state: 'done' },
            { thread: 'T2', op: 'load', effect: 'reads 0', state: 'done' },
            { thread: 'T1', op: 'add', effect: 'eax = 1', state: 'done' },
            { thread: 'T2', op: 'add', effect: 'eax = 1', state: 'done' },
            { thread: 'T1', op: 'store', effect: 'counter = 1', state: 'active' },
            { thread: 'T2', op: 'store', effect: 'counter = 1', state: 'active' },
          ],
          memory: { label: 'counter', value: '1', state: 'bad' },
          outcome: { tone: 'bad', label: 'Lost update', text: 'Two increments ran, but the final value is 1 instead of 2.' },
          caption: 'Each thread is individually correct. The interleaving loses one increment.',
        },
        tradeoff('Both threads behaved correctly in isolation; only the interleaving is wrong. There is no thread to blame.'),
      ),
      step(
        'Good interleaving',
        'A correct interleaving',
        "Now let T1 finish all three steps before T2 starts. T1 loads 0, adds one, stores 1. T2 loads 1, adds one, stores 2. Final value: 2. Other serial orders also give 2. The bug is not that increments are broken; it is that the correct result requires the three steps of one thread not to overlap the three steps of another.",
        {
          kind: 'interleave',
          threads: [
            { id: 'T1', label: 'Thread 1', tone: 'a', code: [ { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' } ] },
            { id: 'T2', label: 'Thread 2', tone: 'b', code: [ { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' } ] },
          ],
          order: [
            { thread: 'T1', op: 'load', effect: 'reads 0', state: 'done' },
            { thread: 'T1', op: 'add', effect: 'eax = 1', state: 'done' },
            { thread: 'T1', op: 'store', effect: 'counter = 1', state: 'done' },
            { thread: 'T2', op: 'load', effect: 'reads 1', state: 'done' },
            { thread: 'T2', op: 'add', effect: 'eax = 2', state: 'done' },
            { thread: 'T2', op: 'store', effect: 'counter = 2', state: 'good' },
          ],
          memory: { label: 'counter', value: '2', state: 'good' },
          outcome: { tone: 'good', label: 'Serial order', text: 'Both increments survive. The schedule happened to be kind.' },
          caption: 'One serial interleaving works; the interleaving from the previous step does not.',
        },
        remember('A race is a property of all possible interleavings. Testing one schedule only samples one interleaving.'),
      ),
      step(
        'Heisenbugs',
        'Why races hide',
        "A race condition is a timing-dependent bug. Under a debugger, or with logging enabled, the schedule changes and the bug disappears — a heisenbug. A data race is the specific case of two threads touching the same memory, at least one writing, without synchronisation. The fix is not to hope for a kind schedule; it is to establish happens-before through a lock, an atomic operation or a message.",
        {
          kind: 'kv',
          rows: [
            { k: 'Race condition', v: 'Correctness depends on timing', note: 'The program is wrong on some schedules even when every run looks fine.', tone: 'warn' },
            { k: 'Data race', v: 'Two threads access the same memory, at least one writes, with no synchronisation', note: 'In C/C++ this is undefined behaviour, not just a surprising value.', tone: 'bad' },
            { k: 'Happens-before', v: 'A guarantee that one action is visible before another', note: 'A lock release happens-before a later acquire of the same lock.' },
            { k: 'Heisenbug', v: 'A bug that vanishes when you observe it', note: 'Debuggers, printf and timing changes all perturb the schedule.' },
            { k: 'Flaky test', v: 'A test that passes on the good schedule', note: 'One passing run proves little about a racy program.' },
          ],
          caption: 'Vocabulary that keeps the conversation precise.',
        },
        remember('A data race means the language and hardware give you no guarantee at all; results become undefined, not merely surprising.'),
      ),
      step(
        'Atomicity',
        'Making it atomic',
        "Atomicity means a group of steps is either invisible to other threads or happens as one unit. A mutex does this by ensuring only one thread enters the critical section; a hardware atomic instruction does it for a single load-modify-store. With either, the two increments below are forced into serial orders and the result is 2 every time, regardless of the scheduler.",
        {
          kind: 'interleave',
          threads: [
            { id: 'T1', label: 'Thread 1 · locked', tone: 'a', code: [ { op: 'lock', detail: 'acquire mutex' }, { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' }, { op: 'unlock', detail: 'release mutex' } ] },
            { id: 'T2', label: 'Thread 2 · locked', tone: 'b', code: [ { op: 'lock', detail: 'blocks until T1 unlocks' }, { op: 'load', detail: 'eax ← counter' }, { op: 'add', detail: 'eax ← eax + 1' }, { op: 'store', detail: 'counter ← eax' }, { op: 'unlock', detail: 'release mutex' } ] },
          ],
          order: [
            { thread: 'T1', op: 'critical section', effect: 'load 0 → add → store 1', state: 'done' },
            { thread: 'T2', op: 'critical section', effect: 'load 1 → add → store 2', state: 'good' },
          ],
          memory: { label: 'counter', value: '2', state: 'good' },
          outcome: { tone: 'good', label: 'Serialised', text: 'No interleaving can split either critical section. The answer is 2 on every schedule.' },
          caption: 'The mutex turns two racing sequences into two serial ones.',
        },
        remember('Without synchronisation, the schedule decides your result. Atomicity removes the scheduler from the answer.'),
      ),
    ],
    learn: [
      'What threads share and what each thread keeps for itself',
      'Why counter++ is three steps and how interleavings lose updates',
      'The difference between a race condition, a data race and happens-before',
    ],
    takeaways: [
      'Threads share memory and files, so they communicate cheaply — and race cheaply too.',
      'Load–modify–store sequences are not atomic; interleaving them can lose updates and produce nondeterministic results.',
      'Synchronisation exists to force a happens-before order, collapsing the set of allowed schedules to safe ones.',
    ],
    quiz: {
      q: 'Two threads each run counter++ once, starting from 0. Which final value is possible on a modern CPU without synchronisation?',
      options: [
        'Only 2',
        'Only 1',
        'Either 1 or 2, depending on the interleaving',
        'Only 0',
      ],
      answer: 2,
      explain: 'If both loads happen before either store, both read 0 and the final value is 1. If the increments run serially, the final value is 2. Other interleavings may also produce either result.',
    },
  },

  {
    id: 'locks',
    module: 3,
    title: 'Locks from First Principles',
    subtitle: 'Before you call lock() and trust it, know what it must guarantee, which hardware instruction makes it possible, and why waiting is a design choice.',
    minutes: 10,
    steps: [
      step(
        'Requirements',
        'What a critical section needs',
        "A critical section is code that touches shared state and must not interleave with itself. A correct lock must guarantee three things: mutual exclusion, so at most one thread is inside; progress, so if the section is free and someone wants in, someone gets in; and bounded waiting, so no thread waits forever while others cut in. It must work without assuming how fast threads run.",
        {
          kind: 'kv',
          rows: [
            { k: 'Mutual exclusion', v: 'At most one thread is inside the critical section', note: 'The basic safety property.', tone: 'accent' },
            { k: 'Progress', v: 'A free lock lets someone in', note: 'A thread stuck outside the section cannot block everyone else forever.' },
            { k: 'Bounded waiting', v: 'A waiting thread gets in after finitely many others', note: 'No starvation; a queue is the usual way to guarantee it.' },
            { k: 'No timing assumptions', v: 'Correctness cannot rely on threads running at a particular speed', note: 'The scheduler may pause any thread at any instruction.' },
          ],
          caption: 'The three standard requirements for a lock, plus the rule that makes them hard.',
        },
        remember('Test every lock design against an adversarial scheduler: one that can pause any thread at any instruction for any length of time.'),
      ),
      step(
        'Interrupts',
        'Why disabling interrupts fails',
        "On a single-core kernel, disabling interrupts around a critical section prevents preemption, so it looks like a lock. It fails almost everywhere else: user programs cannot disable interrupts, and on a multicore CPU other cores keep running without them. Long interrupt-off sections also delay device servicing and hurt latency.",
        {
          kind: 'steps',
          items: [
            { title: 'Single-core kernel', text: 'Disabling interrupts prevents preemption inside the kernel. Works for tiny sections.', state: 'good', tag: 'yes' },
            { title: 'User mode', text: 'A privileged instruction; an ordinary program cannot execute it.', state: 'bad', tag: 'no' },
            { title: 'Multicore', text: 'Other cores keep executing and can enter the same critical section.', state: 'bad', tag: 'no' },
            { title: 'Latency', text: 'Interrupts stay off for the section, delaying timers and devices.', state: 'warn', tag: 'cost' },
          ],
          caption: 'Interrupt disabling is a special-purpose kernel tool, not a general lock.',
        },
        tradeoff('Disabling interrupts is cheap for a few kernel instructions, but unacceptable as a user-space mechanism and insufficient on multicore.'),
      ),
      step(
        'Atomics',
        'Hardware primitives',
        "CPUs provide atomic read-modify-write instructions. Test-and-set writes 1 to a flag and returns the old value, so exactly one contender sees 0. Compare-and-swap takes an expected value and a new value, and updates only if the current value matches. Both are indivisible, and both can be built into locks, counters and lock-free structures.",
        {
          kind: 'annotation',
          title: 'two building blocks',
          lines: [
            { text: '// atomic test-and-set: returns the old value, sets *flag = 1', state: 'done' },
            { text: 'old = test_and_set(&flag);', state: 'active', note: 'one indivisible instruction' },
            { text: 'if (old == 0) { /* we won the lock */ }', state: 'good' },
            { text: '' },
            { text: '// atomic compare-and-swap: update only if nothing changed', state: 'done' },
            { text: 'cas(&lock, 0, 1);   // if (lock == 0) lock = 1; return success', state: 'active', note: 'read + compare + write, atomically' },
          ],
          annotations: [
            { label: 'Test-and-set', text: 'Writes 1 and reports what was there. Two callers cannot both see 0.' },
            { label: 'Compare-and-swap', text: 'Used for locks, reference counts, and optimistic updates; a failed CAS means retry.' },
            { label: 'Memory ordering', text: 'Real instructions also carry ordering guarantees (acquire/release) so critical sections do not leak.' },
          ],
          caption: 'Hardware gives us tiny atomic steps; locks are built on top.',
        },
        remember('Hardware supplies only small atomic steps. Locks, semaphores and queues are software built on top of them.'),
      ),
      step(
        'Spinlock',
        'A spinlock in four lines',
        "A spinlock uses test-and-set in a loop: if the old value was 0 you took the lock, otherwise you try again. The waiting thread busy-waits, burning CPU but avoiding a context switch. That is a good trade when the section is a few nanoseconds and the lock is rarely contended. It is terrible when the holder is descheduled or when there are more threads than cores.",
        {
          kind: 'lock',
          name: 'spinlock · flag',
          mode: 'spin',
          state: 'held',
          owner: { thread: 'T1', detail: 'inside a very short critical section' },
          queue: [
            { thread: 'T2', state: 'spinning', detail: 'test_and_set → 1 · retry' },
            { thread: 'T3', state: 'spinning', detail: 'test_and_set → 1 · retry' },
          ],
          action: { thread: 'T1', text: 'unlock: store 0 → the next test_and_set returns 0 and wins', tone: 'good' },
          caption: 'Waiters stay runnable and keep asking. The lock is a single integer with no owner tracking.',
        },
        tradeoff('Spinning avoids a context switch but burns CPU; it only pays when the wait will be very short and a core is available.'),
      ),
      step(
        'Sleeping mutex',
        'A sleeping mutex',
        "A sleeping mutex keeps an owner and a wait queue. A thread that finds the lock held adds itself to the queue and parks (sleeps) after an atomic compare-and-swap fails. On unlock, if the queue is non-empty, ownership is handed directly to the first waiter, which is unparked. Linux builds these from futexes: an atomic integer in user space plus a kernel wait queue when contention appears.",
        {
          kind: 'lock',
          name: 'mutex',
          mode: 'sleep',
          state: 'held',
          owner: { thread: 'T1', detail: 'inside the critical section' },
          queue: [
            { thread: 'T2', state: 'parked', detail: 'sleeping in the wait queue' },
            { thread: 'T3', state: 'parked', detail: 'sleeping behind T2' },
          ],
          action: { thread: 'T1', text: 'unlock → hand ownership to T2 and wake it; T2 re-checks, then enters', tone: 'good' },
          caption: 'Waiters sleep instead of burning CPU. The owner field lets the kernel hand off the lock fairly.',
        },
        remember('An uncontended mutex is just an atomic instruction in user space; the kernel is only involved when a waiter has to sleep.'),
      ),
      step(
        'Trade-offs',
        'Spin vs sleep, and contention',
        "Uncontended locks cost tens of nanoseconds. Under contention, spinning helps only for very short waits; sleeping costs a microsecond or two per park and wake but saves CPU for real work. Performance also depends on granularity: one global lock serialises everything, while per-bucket locks scale until cache lines ping-pong. More locks mean more chances for deadlock.",
        {
          kind: 'kv',
          rows: [
            { k: 'Uncontended lock', v: 'One atomic operation in user space', note: 'Tens of nanoseconds; no kernel involvement.', tone: 'good' },
            { k: 'Very short contention', v: 'Spinning can win', note: 'The holder is about to release; a sleep/wake would cost more than the wait.' },
            { k: 'Long contention', v: 'Sleep instead of spin', note: 'Parking frees the core for useful work; wake-up costs microseconds.', tone: 'accent' },
            { k: 'Coarse-grained lock', v: 'Few locks, simple, serialises unrelated work', note: 'Low overhead but poor scaling under contention.' },
            { k: 'Fine-grained locks', v: 'Per-bucket or per-object locks scale until cache lines bounce', note: 'More overhead and a much larger lock-order surface.', tone: 'warn' },
            { k: 'More locks', v: 'More parallelism, more deadlock risk', note: 'Every extra lock needs a place in the global order.' },
          ],
          caption: 'Contention is the regime where wait strategy and lock granularity actually matter.',
        },
        remember('Locks are a hardware-atomic check plus a wait strategy; both the check and the wait have costs, and contention is where they show up.'),
      ),
    ],
    learn: [
      'The three requirements a lock must satisfy and why timing assumptions are forbidden',
      'How test-and-set and compare-and-swap make a lock possible',
      'When a spinlock is better than a sleeping mutex, and why contention changes the answer',
    ],
    takeaways: [
      'Correct locks guarantee mutual exclusion, progress and bounded waiting without assuming thread speeds.',
      'Hardware atomics like test-and-set and compare-and-swap are the foundation; spinlocks and sleeping mutexes differ only in how they wait.',
      'Uncontended locking is cheap; under contention, wait strategy and lock granularity decide both throughput and deadlock risk.',
    ],
    quiz: {
      q: 'Why can a spinlock be a bad choice when there are more runnable threads than CPU cores?',
      options: [
        'Test-and-set is not atomic on multicore CPUs.',
        'A spinning thread consumes a core while the lock holder may be descheduled and unable to run.',
        'Spinlocks cannot provide mutual exclusion.',
        'The kernel disables interrupts for every spin.',
      ],
      answer: 1,
      explain: 'Spinning wastes a scheduling slot. If the holder is not currently running, waiters can burn whole quanta before the holder gets a core to release the lock. A sleeping mutex parks waiters instead.',
    },
  },

  {
    id: 'condition-variables',
    module: 3,
    title: 'Wait, Signal, Bounded Buffer',
    subtitle: 'A lock says who may touch shared state. A condition variable says when the state is worth touching. The predicate is the point.',
    minutes: 10,
    steps: [
      step(
        'The gap',
        'A lock is not enough',
        "A lock protects shared state, but it cannot make a thread wait for a condition to become true. If a consumer holds the mutex while waiting for a buffer to become non-empty, the producer can never acquire the mutex to add an item. The consumer must release the lock and sleep in one atomic step; otherwise a signal between unlock and sleep is lost.",
        {
          kind: 'lock',
          name: 'mutex (the only one)',
          mode: 'sleep',
          state: 'held',
          owner: { thread: 'C1', detail: 'wants buffer non-empty; cannot proceed while holding the lock' },
          queue: [{ thread: 'P1', state: 'waiting', detail: 'blocked on the mutex; cannot add an item' }],
          action: { thread: 'C1', text: 'stuck: it must release the lock and go to sleep as one atomic step', tone: 'bad' },
          caption: 'Holding the lock while waiting for a condition blocks the very thread that could make the condition true.',
        },
        remember('The core problem of a condition variable is atomic release-and-sleep; if unlock and sleep are separate, a wakeup can fall into the gap.'),
      ),
      step(
        'wait & signal',
        'wait, signal, re-check',
        "A condition variable is a wait queue attached to a predicate. wait(cv, mutex) atomically releases the mutex and puts the caller to sleep; when it wakes, it reacquires the mutex before returning. signal(cv) wakes one waiter, if any, without releasing the mutex. The state being waited on is always protected by the same mutex, so checking the predicate and deciding to wait are race-free.",
        {
          kind: 'annotation',
          title: 'consumer side of a bounded buffer',
          lines: [
            { text: 'lock(&m);', state: 'done' },
            { text: 'while (count == 0) {', state: 'active', note: 'predicate guarded by m' },
            { text: '    wait(&not_empty, &m);', state: 'active', note: 'atomically: unlock m + sleep; on wake: re-lock m' },
            { text: '}', state: 'active' },
            { text: 'item = take_one();      // count goes down', state: 'active' },
            { text: 'signal(&not_full);      // wake one producer', state: 'active' },
            { text: 'unlock(&m);', state: 'done' },
          ],
          annotations: [
            { label: 'wait', text: 'Releases the mutex and sleeps atomically. Before returning it reacquires the mutex.' },
            { label: 'signal', text: 'Wakes one waiter if any. It does not release the mutex and does not transfer it.' },
            { label: 'Predicate', text: 'count == 0 is ordinary shared state, so it is only read while holding m.' },
            { label: 'No value stored', text: 'A signal with no waiter is forgotten. That is why the predicate must be checked in a loop.' },
          ],
          caption: 'The condition variable is the waiting room; the predicate decides whether you may leave.',
        },
        tradeoff('A condition variable carries no state of its own. All meaning lives in the predicate checked under the mutex, and a signal with no waiter disappears.'),
      ),
      step(
        'while loop',
        'Why the while loop is mandatory',
        "You must re-check the predicate in a while loop, not an if. Three things can go wrong after waking: a spurious wakeup with no signal at all; another consumer grabbed the item between your wakeup and your reacquisition of the mutex; or a signal fired before you slept and you never saw it. If the condition is false on wake, you sleep again.",
        {
          kind: 'steps',
          items: [
            { title: 'Spurious wakeup', text: 'wait() is allowed to return without any signal. The predicate may still be false.', state: 'bad', tag: 'POSIX allows it' },
            { title: 'Stolen item', text: 'Two consumers wake; the first one takes the item before you reacquire the mutex.', state: 'bad', tag: 'race' },
            { title: 'Lost wakeup', text: 'A signal fires before you sleep and no waiter is registered. Your predicate check is stale after you wake.', state: 'bad', tag: 'timing' },
            { title: 'while (!predicate) wait()', text: 'Re-check under the mutex after every wakeup; sleep again if the predicate is still false.', state: 'good', tag: 'correct' },
          ],
          caption: 'Use if and you have a bug on three different schedules. Use while and all three cases collapse into “check again”.',
        },
        remember('The while loop is the correctness condition, not defensive style. The predicate is the truth; the condition variable is only a hint that it may have changed.'),
      ),
      step(
        'Setup',
        'Bounded buffer: the setup',
        "Consider a bounded buffer of five slots shared by producers and consumers. Three synchronisation objects protect it: a mutex guards the slots and counters; not_full parks producers when count equals capacity; not_empty parks consumers when count is zero. Every operation holds the mutex, checks its predicate, changes the count, and signals the opposite condition.",
        {
          kind: 'buffer',
          capacity: 5,
          slots: [
            { item: 'A', state: 'full' },
            { item: 'B', state: 'full' },
            { item: 'C', state: 'full' },
            { item: '', state: 'empty' },
            { item: '', state: 'empty' },
          ],
          head: 0,
          tail: 3,
          counts: { count: 3, in: 3, out: 0 },
          conditions: [
            { name: 'mutex', state: 'held', detail: 'guards count, in, out and the slots', waiters: ['C1'] },
            { name: 'not_full', state: 'free', detail: 'producers wait here when count == 5' },
            { name: 'not_empty', state: 'free', detail: 'consumers wait here when count == 0' },
          ],
          actors: [
            { thread: 'P1', action: 'put(D): count 3 → 4, then signal(not_empty)', state: 'active' },
            { thread: 'C1', action: 'waiting for the mutex to call get()', state: 'idle' },
          ],
          caption: 'Five slots, three full. Head is the next slot to read; tail is the next slot to write.',
        },
        remember('One condition per direction: producers wait for not_full, consumers wait for not_empty. Sharing one condition between both roles forces broadcasts.'),
      ),
      step(
        'Full buffer',
        'Full buffer: producer sleeps',
        "The buffer is full: count is 5, so in equals out. Producer P2 calls put(), acquires the mutex, sees count == 5, and calls wait(not_full). That releases the mutex and parks P2. Consumer C1 acquires the mutex, removes item A, decrements count to 4, and signals not_full. P2 moves to the ready queue, reacquires the mutex later, and re-checks.",
        {
          kind: 'buffer',
          capacity: 5,
          slots: [
            { item: '', state: 'consumed' },
            { item: 'B', state: 'full' },
            { item: 'C', state: 'full' },
            { item: 'D', state: 'full' },
            { item: 'E', state: 'full' },
          ],
          head: 1,
          tail: 0,
          counts: { count: 4, in: 0, out: 1 },
          conditions: [
            { name: 'mutex', state: 'held', detail: 'held by C1', waiters: [] },
            { name: 'not_full', state: 'signaled', detail: 'P2 was parked here; now woken', waiters: ['P2'] },
            { name: 'not_empty', state: 'free', detail: 'no consumer is waiting' },
          ],
          actors: [
            { thread: 'C1', action: 'get() → A; count 5 → 4; signal(not_full)', state: 'active' },
            { thread: 'P2', action: 'wake from not_full; wait for mutex; re-check count < 5', state: 'signaled' },
          ],
          caption: 'After the consumer removes A: one slot is free, and P2 has been woken — but it does not own the mutex yet.',
        },
        remember('signal() does not hand over the mutex. The woken waiter still has to compete for it and re-check its predicate.'),
      ),
      step(
        'Signal vs broadcast',
        'Signal or broadcast?',
        "signal wakes one waiter; broadcast wakes all of them, who then race for the mutex and re-check. Signal is enough when any single waiter can make progress and all waiters share the same predicate — the bounded buffer uses one condition per direction. Broadcast is needed when a state change could enable only some waiters, or when different predicates share one condition variable. Broadcast costs a thundering herd.",
        {
          kind: 'kv',
          rows: [
            { k: 'signal(cv)', v: 'Wake one waiter, if any', note: 'Cheap and precise when every waiter is interchangeable.', tone: 'good' },
            { k: 'broadcast(cv)', v: 'Wake every waiter', note: 'They all re-check; only some can proceed.', tone: 'warn' },
            { k: 'When signal works', v: 'Any one waiter can make progress, and all wait on the same predicate', note: 'Bounded buffer: not_full waiters are all producers; not_empty waiters are all consumers.' },
            { k: 'When broadcast is needed', v: 'Waiters check different predicates, or only a specific waiter can proceed', note: 'Example: “space freed” and “count reached 10” sharing one condition.' },
            { k: 'Thundering herd', v: 'Many woken threads fight for one mutex, most go back to sleep', note: 'Correct, but wasteful under high contention.' },
          ],
          caption: 'Signal versus broadcast is a question about who is waiting and whether they are interchangeable.',
        },
        remember('Condition variables are useless without the predicate they guard; wait, signal and the while loop only make sense around that predicate.'),
      ),
    ],
    learn: [
      'Why wait must release the lock and sleep atomically',
      'Why the predicate must be re-checked in a while loop after every wakeup',
      'How mutex + not_full + not_empty cooperate in a bounded buffer',
    ],
    takeaways: [
      'A condition variable is just a wait queue; the real state is an ordinary predicate protected by the mutex.',
      'wait() releases the mutex and sleeps atomically, then reacquires before returning; the while loop handles every wakeup race.',
      'signal wakes one suitable waiter; broadcast wakes all and is only needed when waiters are not interchangeable.',
    ],
    quiz: {
      q: 'Why must a call to wait(cv, mutex) be wrapped in while (!predicate) rather than if (!predicate)?',
      options: [
        'Because wait() returns without reacquiring the mutex.',
        'Because wait() may wake spuriously, another thread may consume the condition first, or the predicate may be false for any other reason after reacquiring the mutex.',
        'Because signal() only works if the waiter is inside an if statement.',
        'Because the mutex stops being held while waiting, and a while loop is required to reacquire it.',
      ],
      answer: 1,
      explain: 'POSIX explicitly allows spurious wakeups, and even a real signal can be followed by another thread taking the item before this waiter reacquires the mutex. Only re-checking the predicate decides whether waiting is still necessary.',
    },
  },

  {
    id: 'semaphores-and-deadlock',
    module: 3,
    title: 'Semaphores & Deadlock',
    subtitle: 'A semaphore is a counter with a waiting room. Once two threads wait on each other in a cycle, no counter can save them — ordering can.',
    minutes: 11,
    steps: [
      step(
        'Semaphore',
        'Semaphore = count + queue',
        "A semaphore is an integer with two atomic operations. wait(S) (also called P or down) decrements the count; if the result is negative, the caller sleeps. signal(S) (V or up) increments the count; if someone is waiting, one is woken. Initialise it to 1 and it acts as a mutex. Initialise it to N and at most N threads can pass — a counting semaphore for a pool of N resources.",
        {
          kind: 'annotation',
          title: 'semaphore semantics',
          lines: [
            { text: 'wait(S):', state: 'active' },
            { text: '    S = S - 1          // atomic', note: 'decrement' },
            { text: '    if (S < 0) sleep() // park on S’s wait queue' },
            { text: '' },
            { text: 'signal(S):', state: 'active' },
            { text: '    S = S + 1          // atomic', note: 'increment' },
            { text: '    if (S <= 0) wake_one()' },
            { text: '' },
            { text: 'S = 1  → mutual exclusion      S = N  → at most N holders', state: 'good', note: 'initial count = permits' },
          ],
          annotations: [
            { label: 'Negative count', text: 'Its magnitude is the number of sleepers waiting for a permit.' },
            { label: 'Init 1', text: 'Binary semaphore: one holder at a time, like a mutex but without ownership.' },
            { label: 'Init N', text: 'Counting semaphore: at most N threads inside, e.g. a pool of N database connections.' },
          ],
          caption: 'Two atomic operations on one integer, plus a wait queue hidden behind the scenes.',
        },
        remember('The count is how many permits remain, not how many resources exist. A negative count equals the number of threads asleep waiting for a permit.'),
      ),
      step(
        'Patterns',
        'Three semaphore patterns',
        "Three patterns cover most uses. Mutual exclusion: wait before the critical section, signal after. Ordering: initialise a semaphore to 0; thread B waits, thread A does the work and signals, so B proceeds only after A. Bounded buffer: empty starts at N and full at 0; the producer waits on empty and signals full, the consumer does the reverse, with a separate mutex guarding the slots.",
        {
          kind: 'kv',
          rows: [
            { k: 'Mutual exclusion', v: 'init 1 · wait(S) … critical section … signal(S)', note: 'Same shape as a mutex, except any thread may signal.', tone: 'accent' },
            { k: 'Ordering', v: 'init 0 · A: work(); signal(S)  B: wait(S); use result()', note: 'B can only pass after A has posted the permit.' },
            { k: 'Bounded buffer', v: 'empty = N, full = 0, mutex = 1', note: 'Producer: wait(empty), wait(mutex), put, signal(mutex), signal(full). Consumer: mirror with full/empty.' },
            { k: 'Rule of thumb', v: 'Signal the semaphore you waited on', note: 'Semaphores have no owner; the compiler cannot catch a mismatched pair.', tone: 'warn' },
          ],
          caption: 'Exclusion, ordering and resource counting from the same two operations.',
        },
        tradeoff('Semaphores are compact and can express ordering as well as exclusion, but they carry no ownership; any thread can signal them, which makes misuse easy.'),
      ),
      step(
        'Coffman',
        "Deadlock's four conditions",
        "A deadlock is a set of threads each waiting for an event only another thread in the set can cause. Four conditions must all hold: mutual exclusion (resources are not shareable), hold-and-wait (a thread keeps what it has while asking for more), no preemption (resources cannot be taken away), and circular wait (a cycle of threads waiting on each other). Break any one and deadlock is impossible.",
        {
          kind: 'kv',
          rows: [
            { k: '1 · Mutual exclusion', v: 'A resource can be held by only one thread at a time', note: 'Locks and non-shareable devices qualify.' },
            { k: '2 · Hold-and-wait', v: 'A thread holds one resource while waiting for another', note: 'Acquiring nothing until all resources are available breaks this.' },
            { k: '3 · No preemption', v: 'Resources cannot be forcibly taken from a holder', note: 'try-lock with backoff or rollback breaks this.' },
            { k: '4 · Circular wait', v: 'A cycle of threads, each waiting for a resource held by the next', note: 'A global lock order breaks this.', tone: 'accent' },
            { k: 'All four', v: 'Deadlock is possible', note: 'Remove any one condition and a cycle cannot sustain itself.', tone: 'warn' },
          ],
          caption: 'The Coffman conditions: a checklist of places to intervene.',
        },
        remember('The four conditions are a design checklist. Do not just recite them — find one you can break in your system.'),
      ),
      step(
        'Deadlock',
        'A lock-order deadlock',
        "Thread T1 acquires lock A, then asks for lock B. Thread T2 acquires B, then asks for A. If each grabs its first lock before either asks for the second, T1 waits for B (held by T2) and T2 waits for A (held by T1). Neither releases anything. The wait-for graph has a cycle, so both sleep forever unless something external intervenes.",
        {
          kind: 'waitgraph',
          nodes: [
            { id: 'T1', label: 'T1', type: 'thread', detail: 'holds A · waits for B', state: 'waiting' },
            { id: 'T2', label: 'T2', type: 'thread', detail: 'holds B · waits for A', state: 'waiting' },
            { id: 'A', label: 'lock A', type: 'resource', detail: 'held by T1', state: 'holder' },
            { id: 'B', label: 'lock B', type: 'resource', detail: 'held by T2', state: 'holder' },
          ],
          edges: [
            { from: 'T1', to: 'B', label: 'waits for' },
            { from: 'B', to: 'T2', label: 'held by' },
            { from: 'T2', to: 'A', label: 'waits for' },
            { from: 'A', to: 'T1', label: 'held by', cycle: true },
          ],
          verdict: { tone: 'bad', title: 'Deadlock', text: 'Wait-for cycle: T1 → B → T2 → A → T1. No thread can run, so nothing releases.' },
          caption: 'Both threads acquired their first lock before requesting the second; the two acquisitions interleaved badly.',
        },
        remember('Deadlock needs a cycle. If every thread acquires locks in one global order, a cycle cannot form.'),
      ),
      step(
        'Ordering',
        'Ordering breaks the cycle',
        "Give every lock a fixed global order and require each thread to acquire locks in increasing order. Suppose T1 holds A and asks for B, so A comes before B. T2 cannot hold B while waiting for A, because that would mean acquiring B before A, violating the order. T2 simply waits for A while holding nothing. T1 finishes, releases both, and T2 proceeds. The cycle is gone.",
        {
          kind: 'waitgraph',
          nodes: [
            { id: 'T1', label: 'T1', type: 'thread', detail: 'holds A · wants B', state: 'active' },
            { id: 'T2', label: 'T2', type: 'thread', detail: 'wants A · holds nothing', state: 'waiting' },
            { id: 'A', label: 'lock A', type: 'resource', detail: 'held by T1', state: 'holder' },
            { id: 'B', label: 'lock B', type: 'resource', detail: 'free · next in order', state: 'normal' },
          ],
          edges: [
            { from: 'T2', to: 'A', label: 'waits for' },
            { from: 'A', to: 'T1', label: 'held by' },
            { from: 'T1', to: 'B', label: 'acquires' },
          ],
          verdict: { tone: 'good', title: 'No cycle', text: 'T2 waits for A without holding anything. T1 takes B, finishes, releases both, and T2 continues.' },
          caption: 'A < B is enforced for every thread. Holding B while waiting for A is now impossible.',
        },
        tradeoff('Global lock ordering is simple to reason about, but the chosen order can force you to acquire locks earlier, or hold them longer, than you would like.'),
      ),
      step(
        'Prevent vs avoid',
        'Prevention, avoidance, detection',
        "Prevention breaks a Coffman condition: a global lock order (no circular wait), all-at-once acquisition (no hold-and-wait), or try-lock with backoff. Avoidance grants a request only if a safe completion order still exists — Banker’s algorithm — which needs every thread’s maximum claim known in advance. Detection finds cycles in a wait-for graph and kills or rolls back a victim. Databases do detection; general-purpose kernels mostly rely on ordering conventions and recovery.",
        {
          kind: 'kv',
          rows: [
            { k: 'Prevention', v: 'Design so a condition can never hold', note: 'Lock order, acquire-all-or-none, try-lock + backoff. Common in kernels and application code.', tone: 'good' },
            { k: 'Avoidance', v: 'Banker’s algorithm: grant only if a safe sequence remains', note: 'Needs maximum claims up front and adds cost to every request; rare in practice.' },
            { k: 'Detection', v: 'Build a wait-for graph; find cycles; abort or roll back a victim', note: 'Databases and distributed systems do this because rollback is already supported.' },
            { k: 'Ignore + recover', v: 'Let it happen; restart or time out', note: 'Some systems rely on coarse timeouts and external recovery; cheap until it bites.', tone: 'warn' },
          ],
          caption: 'Four families of responses, each with a different information requirement.',
        },
        tradeoff('Avoidance is safe but needs future claims and extra work per request; detection is precise but needs a recovery path; most kernels choose prevention by convention.'),
      ),
      step(
        'Discipline',
        'Discipline beats runtime',
        "Deadlock prevention is mostly a discipline, not a runtime feature. Write the lock order down; acquire locks in that order; prefer try-lock with backoff when the order cannot be followed; never call unknown code while holding a lock; keep critical sections short; and treat a timeout as a symptom, not a fix. Tests rarely reproduce deadlocks reliably — code review and lock-order rules do.",
        {
          kind: 'steps',
          items: [
            { title: 'Write the lock order down', text: 'One documented global order for every lock, reviewed with the code.', state: 'active', tag: 'rule' },
            { title: 'Acquire in that order', text: 'Every path takes locks from low to high; no exceptions for “just this one” case.', state: 'good', tag: 'rule' },
            { title: 'Never call unknown code under a lock', text: 'A callback can take another lock you do not know about, creating a cycle you cannot see.', state: 'warn', tag: 'rule' },
            { title: 'try-lock + backoff', text: 'When ordering is impossible, release what you hold, wait, and retry from scratch.', state: 'good', tag: 'escape hatch' },
            { title: 'Timeouts are symptoms', text: 'A timeout does not prevent deadlock; it only decides how long you wait before noticing.', state: 'warn', tag: 'not a fix' },
          ],
          caption: 'The most effective deadlock defence is a small set of rules that everyone follows.',
        },
        remember('Deadlock prevention is mostly a discipline about ordering, not a runtime feature.'),
      ),
    ],
    learn: [
      'How a semaphore count represents permits and how it supports exclusion, ordering and resource limits',
      'The four Coffman conditions and how to spot a wait-for cycle',
      'Why lock ordering prevents deadlock and how prevention compares with avoidance and detection',
    ],
    takeaways: [
      'A semaphore is an atomic counter plus a wait queue; init 1 gives exclusion, init N gives a resource pool, init 0 gives ordering.',
      'Deadlock requires all four Coffman conditions; removing any one — usually circular wait via lock ordering — makes it impossible.',
      'Prevention is a design discipline about lock order and acquisition patterns; avoidance and detection cost information and recovery machinery most kernels avoid.',
    ],
    quiz: {
      q: 'T1 locks A then wants B; T2 locks B then wants A. Which single change prevents deadlock without adding a timeout?',
      options: [
        'Make both locks spinlocks.',
        'Require every thread to acquire A before B, so T2 waits for A while holding nothing.',
        'Increase both threads’ priorities.',
        'Use a semaphore initialised to 2 instead of two mutexes.',
      ],
      answer: 1,
      explain: 'A global lock order removes circular wait. T2 cannot hold B while waiting for A, so the cycle T1 → B → T2 → A → T1 cannot form. Spinning, priorities and a count of 2 do not remove the cycle.',
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // Module 04 · Storage & filesystems
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'io-and-disks',
    module: 4,
    title: 'From Syscall to Device',
    subtitle: 'A write() is a request that travels through a relay of layers. Each hand-off hides a device, and each adds a little latency.',
    minutes: 10,
    steps: [
      step(
        'The long way down',
        'The long way down',
        "When a program calls write(), the bytes travel through several layers. The syscall enters the VFS, which resolves the file to a filesystem and an inode. The filesystem turns the write into block operations, the block layer merges and schedules them, and a device driver hands them to the controller. Each layer hides the quirks of the one below.",
        {
          kind: 'path',
          nodes: [
            { label: 'write(fd, buf, n)', detail: 'User buffer, file descriptor, length.', state: 'active' },
            { label: 'VFS', detail: 'Resolve fd → open file → inode; check permissions.', state: 'pending' },
            { label: 'Filesystem', detail: 'Map file offset to blocks; allocate if needed.', state: 'pending' },
            { label: 'Block layer', detail: 'Merge adjacent requests, queue, schedule.', state: 'pending' },
            { label: 'Device driver', detail: 'Translate blocks to controller commands.', state: 'pending' },
            { label: 'Device', detail: 'Disk, SSD or network card moves the bytes.', state: 'pending' },
          ],
          callouts: [
            { label: 'Same interface', text: 'The block layer sees blocks, not files; the driver sees commands, not blocks.' },
            { label: 'Buffering', text: 'A write often stops in the page cache and returns before any device I/O happens.' },
            { label: 'Where time goes', text: 'Each hand-off adds queueing, locking and sometimes copying.' },
          ],
          caption: 'The I/O path: abstractions stacked from syscall to silicon.',
        },
        remember('Layers hide quirks, but each adds latency and may copy or queue data. A write is fast when it stops early in the page cache, not because devices are fast.'),
      ),
      step(
        'DMA & IRQ',
        'DMA and interrupts',
        "A disk read would waste a CPU if the CPU had to copy every byte. Instead the driver programs a DMA engine with the memory address and length, then the device writes directly into RAM. When the transfer finishes, the device raises an interrupt request (IRQ); the CPU runs a short handler, completes the request and wakes any waiting process. The CPU is free during the transfer.",
        {
          kind: 'path',
          nodes: [
            { label: 'CPU sets up DMA', detail: 'Driver writes address and length into controller registers.', state: 'active', badge: 'fast' },
            { label: 'Device transfers to RAM', detail: 'Bytes move without the CPU copying them.', state: 'pending', badge: 'DMA' },
            { label: 'IRQ raised', detail: 'Controller signals completion to the interrupt controller.', state: 'pending', badge: 'signal' },
            { label: 'Handler runs', detail: 'Short top-half acknowledges, updates state, wakes the waiter.', state: 'pending' },
            { label: 'Process runnable', detail: 'The blocked reader is placed on the run queue.', state: 'good' },
          ],
          callouts: [
            { label: 'DMA', text: 'The device reads and writes main memory directly; the CPU does not touch each byte.' },
            { label: 'IRQ', text: 'An interrupt tells the CPU a transfer completed, failed or needs attention.' },
            { label: 'Top and bottom half', text: 'The handler does the minimum; slower follow-up work is deferred so interrupts stay enabled.' },
          ],
          caption: 'The CPU starts the transfer and is interrupted when it finishes; the rest is the device’s job.',
        },
        remember('DMA moves the bytes and interrupts announce completion. The CPU sets up and then gets out of the way.'),
      ),
      step(
        'Blocking vs async',
        'Blocking, non-blocking, async',
        "A blocking read puts the caller to sleep until data arrives; that is simple and fine for one thread per connection. A non-blocking descriptor returns EAGAIN immediately, and the program asks readiness through poll, select or epoll. Async I/O, such as POSIX AIO or Linux io_uring, submits a request and collects a completion later, so one thread can keep thousands of operations in flight without a thread per request.",
        {
          kind: 'kv',
          rows: [
            { k: 'Blocking', v: 'read() sleeps until data is ready or an error occurs', note: 'Simplest code; one thread is tied up per outstanding operation.' },
            { k: 'Non-blocking + readiness', v: 'read() returns EAGAIN; epoll/poll reports when to retry', note: 'One event-loop thread can watch many descriptors.' },
            { k: 'Async I/O', v: 'submit request → collect completion later', note: 'io_uring and POSIX AIO; the kernel owns the operation while it is in flight.', tone: 'accent' },
            { k: 'Thread per connection', v: 'Blocking API, many stacks and context switches', note: 'Readable; memory and scheduling costs grow with connections.', tone: 'warn' },
            { k: 'Event loop', v: 'Readiness API, one or few threads', note: 'Scales to many idle connections; every callback must stay short.' },
          ],
          caption: 'Four ways to wait for I/O. They differ in who remembers the pending operation and what blocks.',
        },
        tradeoff('Blocking is easiest to write, readiness polling scales with a single thread, and true async cuts smoothing overhead but makes lifetimes, cancellation and buffer ownership harder.'),
      ),
      step(
        'Disk scheduling',
        'Disk scheduling: moving the head',
        "Hard disks pay for moving the head. On a request stream at cylinders 98, 183, 37, 122, 14, 124, 65 and 67 from head 53, FCFS travels 640 cylinders, SSTF about 236, SCAN (elevator) about 331, and C-SCAN about 382. SSTF is shortest-seek-first and can starve far-away requests; SCAN sweeps back and forth so every request is eventually served. SSDs make this mostly moot.",
        {
          kind: 'cost',
          items: [
            { label: 'FCFS', value: '640 cylinders', pct: 100, note: 'Serves requests in arrival order; lots of back-and-forth.', tone: 'bad' },
            { label: 'SSTF', value: '236 cylinders', pct: 37, note: 'Shortest seek first. Best total movement here, but far requests can starve.', tone: 'good' },
            { label: 'SCAN (elevator)', value: '331 cylinders', pct: 52, note: 'Sweeps in one direction, then reverses; bounded wait, more travel.' },
            { label: 'C-SCAN', value: '382 cylinders', pct: 60, note: 'Sweeps one way only, then jumps back; more uniform wait.' },
          ],
          caption: 'Total head travel for the request stream 98, 183, 37, 122, 14, 124, 65, 67, starting at cylinder 53 (classic illustrative set).',
        },
        tradeoff('Seek scheduling trades total head movement against fairness and starvation. SSTF looks best on average and can ignore the edge of the disk forever.'),
      ),
      step(
        'SSDs',
        'SSDs are not tiny disks',
        "An SSD has no head, so seek time is gone. Under the hood a flash translation layer (FTL) maps logical pages to physical flash pages, because flash cannot be overwritten in place. Writes go to fresh pages; erasure happens in much larger blocks after garbage collection. Wear levelling spreads erases across blocks so no region wears out first. TRIM tells the drive which pages are dead.",
        {
          kind: 'kv',
          rows: [
            { k: 'No moving head', v: 'No seek or rotational delay', note: 'Random reads are close to sequential reads in latency.' },
            { k: 'Read unit', v: 'Flash page, often 4–16 KB', note: 'Small random reads still fetch a whole page.' },
            { k: 'Write and erase', v: 'Program a page; erase a block of hundreds of pages', note: 'Erase is the slow, granular operation; a page cannot be overwritten in place.', tone: 'warn' },
            { k: 'FTL', v: 'Maps logical block addresses to physical pages', note: 'A write goes to a fresh page; the old copy is invalidated. The mapping is remapped.' },
            { k: 'Wear levelling', v: 'Spread erases across physical blocks', note: 'Prevents a hot logical block from wearing out one physical region.' },
            { k: 'TRIM', v: 'Filesystem reports freed ranges to the drive', note: 'Lets the FTL garbage-collect dead pages and keep write latency predictable.' },
          ],
          caption: 'The block interface looks familiar; the device behind it is a small remapping computer.',
        },
        remember('An SSD hides a whole remapping and garbage-collection layer behind the same block interface as a disk.'),
      ),
      step(
        'RAID',
        'RAID: space versus safety',
        "RAID combines disks for capacity, speed or safety. RAID 0 stripes data across disks: full capacity and more bandwidth, but any disk failure loses everything. RAID 1 mirrors each disk: half the capacity, survives one failure per mirror. RAID 5 stripes with one parity block per stripe: N−1 disks of usable capacity and survival of one disk failure, at the cost of parity writes and a slow rebuild.",
        {
          kind: 'kv',
          rows: [
            { k: 'RAID 0 · striping', v: 'N disks → N disks of capacity', note: 'Parallel I/O, no redundancy: any single failure loses the array.', tone: 'bad' },
            { k: 'RAID 1 · mirroring', v: 'N disks → N/2 disks of capacity', note: 'Every write goes to both copies; survives one failure per mirror.', tone: 'good' },
            { k: 'RAID 5 · striping + parity', v: 'N disks → N−1 disks of capacity', note: 'One parity block per stripe; survives one disk failure. Small writes read-modify-write parity.', tone: 'accent' },
            { k: 'Rebuild', v: 'Hours on large disks, with heavy I/O', note: 'A second failure during rebuild loses data; RAID is not backup.', tone: 'warn' },
          ],
          caption: 'RAID is about availability and capacity, not about recovering accidentally deleted files.',
        },
        remember('The OS hides device quirks behind one block interface, and every layer trades latency for throughput; RAID adds a capacity-versus-safety trade on top.'),
      ),
    ],
    learn: [
      'The layers a write passes through from syscall to device',
      'How DMA and interrupts let the CPU avoid copying and waiting',
      'What disk scheduling, SSDs and RAID each trade off',
    ],
    takeaways: [
      'The I/O stack hides device quirks behind the block interface, but each layer adds queueing, copying or latency.',
      'DMA moves data directly into RAM and an interrupt signals completion, freeing the CPU during the transfer.',
      'Disk scheduling trades seek distance for fairness; SSDs hide an FTL and wear levelling; RAID trades usable capacity for redundancy.',
    ],
    quiz: {
      q: 'What is the main job of DMA during a disk read?',
      options: [
        'It translates virtual addresses to physical addresses.',
        'It lets the device transfer data directly into RAM while the CPU is free to run other work.',
        'It schedules requests in elevator order.',
        'It compresses the data before writing it to disk.',
      ],
      answer: 1,
      explain: 'The driver programs the DMA engine, the device moves bytes straight into RAM, and an interrupt tells the CPU when the transfer is done. Address translation is the MMU’s job; scheduling belongs to the block layer.',
    },
  },

  {
    id: 'filesystems',
    module: 4,
    title: 'Filesystems & Crash Consistency',
    subtitle: 'A filesystem is a data structure with a hard requirement: power can vanish between any two instructions, and the data must still make sense afterwards.',
    minutes: 12,
    steps: [
      step(
        'Inodes',
        'File = inode + data blocks',
        "A filesystem gives each file an inode: a fixed-size record holding mode, owner, size, timestamps and pointers to data blocks. The data blocks hold the bytes. With 4 KB blocks, a 12 KB file needs three blocks. Larger files use indirect blocks, which point to more pointers, forming a tree. The inode is the file; its name lives in a directory.",
        {
          kind: 'fsblocks',
          groups: [
            {
              label: 'inode 42',
              note: 'one record in the inode table',
              blocks: [
                { label: 'mode', detail: '-rw-r--r--', state: 'active' },
                { label: 'owner', detail: 'uid 1000', state: 'active' },
                { label: 'size', detail: '12 KB', state: 'active' },
                { label: 'pointers', detail: 'direct[3]', state: 'active' },
                { label: 'indirect', detail: 'none', state: 'free' },
              ],
            },
            {
              label: 'data blocks',
              note: 'three 4 KB blocks, not necessarily adjacent',
              blocks: [
                { label: 'B0', detail: 'bytes 0–4K', state: 'used' },
                { label: 'B1', detail: 'bytes 4–8K', state: 'used' },
                { label: 'B2', detail: 'bytes 8–12K', state: 'used' },
              ],
            },
          ],
          caption: 'The inode holds metadata and pointers; the data blocks hold content. The directory entry that names inode 42 is elsewhere.',
        },
        remember('The inode is the file’s identity. A file name is only a directory entry that points at an inode.'),
      ),
      step(
        'Directories',
        'Directories are name maps',
        "A directory is a file whose data blocks map names to inode numbers. To resolve /home/ada/notes.txt, the kernel reads the root directory, finds home, reads that directory, finds ada, and so on. Each entry stores a name and an inode number, and usually a type and record length. Directories are filesystem-managed data structures; user code cannot write their bytes directly.",
        {
          kind: 'annotation',
          title: 'resolving /home/ada/notes.txt',
          lines: [
            { text: 'inode 7  (/)            "home"      → inode 12', state: 'done', note: 'lookup 1' },
            { text: 'inode 12 (/home)        "ada"       → inode 31', state: 'done', note: 'lookup 2' },
            { text: 'inode 31 (/home/ada)    "notes.txt" → inode 42', state: 'active', note: 'lookup 3' },
            { text: 'inode 42                mode, size, data pointers → the file', state: 'good', note: 'found' },
          ],
          annotations: [
            { label: 'Each component', text: 'Is a lookup in the parent directory plus a permission check.' },
            { label: 'Dot entries', text: '. points at the directory itself; .. points at its parent.' },
            { label: 'Caching', text: 'The dentry cache remembers path components so repeated lookups skip disk I/O.' },
          ],
          caption: 'A path is a chain of name-to-inode lookups starting from the root (or the current directory).',
        },
        tradeoff('Every path component costs a lookup and a permission check; the dentry cache hides most of that cost in the common case.'),
      ),
      step(
        'VFS',
        'VFS: one API, many filesystems',
        "Linux supports ext4, XFS, Btrfs, NFS, procfs and more through the virtual filesystem switch (VFS). VFS defines common objects — superblock, inode, dentry and file — and a common set of operations. open(), read() and write() hit VFS first; it caches recent lookups and dispatches to the right filesystem. procfs and sysfs show that files need not live on a disk at all.",
        {
          kind: 'path',
          nodes: [
            { label: 'read() / write()', detail: 'Syscall with a file descriptor.', state: 'active' },
            { label: 'VFS', detail: 'dentry cache, inode, open-file object; permission checks.', state: 'active', badge: 'dispatch' },
            { label: 'Filesystem', detail: 'ext4, XFS, Btrfs, NFS, procfs, tmpfs…', state: 'pending' },
            { label: 'Backing store', detail: 'Block layer and disk, a network server, or kernel-generated data.', state: 'pending' },
          ],
          callouts: [
            { label: 'Common objects', text: 'superblock (mounted filesystem), inode (a file), dentry (a name), file (an open instance).' },
            { label: 'Virtual files', text: '/proc and /sys answer reads with kernel data, not disk blocks.' },
            { label: 'Why it matters', text: 'Applications do not need different system calls for different filesystems.' },
          ],
          caption: 'VFS is the shim that makes a file descriptor portable across very different storage backends.',
        },
        remember('VFS makes a file descriptor work the same on a local SSD, an NFS mount and a kernel-generated /proc file.'),
      ),
      step(
        'FFS layout',
        'FFS layout and bitmaps',
        "The classic Unix filesystem groups metadata and data. A superblock describes the volume; an inode bitmap marks which inodes are used; a data bitmap marks which blocks are free; then come the inode table and data blocks. Allocating a block sets a bit in the data bitmap and stores the block number in the inode. Block groups keep related inodes and data close for locality.",
        {
          kind: 'fsblocks',
          groups: [
            { label: 'superblock', note: 'volume size, block size, roots', blocks: [ { label: 'S', detail: 'magic + geometry', state: 'active' } ] },
            { label: 'inode bitmap', note: '1 = inode allocated', blocks: [ { label: '1', state: 'used' }, { label: '1', state: 'used' }, { label: '1', state: 'used' }, { label: '0', state: 'free' }, { label: '0', state: 'free' }, { label: '1', state: 'used' }, { label: '0', state: 'free' }, { label: '0', state: 'free' } ] },
            { label: 'data bitmap', note: '1 = data block allocated', blocks: [ { label: '1', state: 'used' }, { label: '0', state: 'free' }, { label: '1', state: 'used' }, { label: '1', state: 'used' }, { label: '1', state: 'used' }, { label: '0', state: 'free' }, { label: '0', state: 'free' }, { label: '0', state: 'free' } ] },
            { label: 'inode table', note: 'fixed-size records', blocks: [ { label: 'i1', detail: 'root', state: 'used' }, { label: 'i2', detail: 'home', state: 'used' }, { label: 'i3', detail: 'file A', state: 'used' }, { label: 'i42', detail: 'file B', state: 'active' }, { label: 'i43', detail: 'free', state: 'free' } ] },
            { label: 'data blocks', note: 'allocated blocks marked in bitmap', blocks: [ { label: 'B0', state: 'used' }, { label: 'B1', state: 'free' }, { label: 'B2', state: 'used' }, { label: 'B3', state: 'used' }, { label: 'B4', state: 'used' }, { label: 'B5', state: 'free' }, { label: 'B6', state: 'free' }, { label: 'B7', state: 'free' } ] },
          ],
          caption: 'A block group in the style of the Fast File System: one bitmap per resource type, then a compact table of inodes, then data.',
        },
        tradeoff('Bitmaps make “find a free block” a cheap scan and keep metadata compact, but every allocation now touches a bitmap and an inode — two places that must agree.'),
      ),
      step(
        'Links',
        'Hard links vs symlinks',
        "A hard link is another directory entry pointing at the same inode. Both names are equal; the inode’s link count tracks how many entries refer to it, and the data is freed only when the count reaches zero. A symbolic link is a separate inode whose data is a path string. It is resolved when used, can cross filesystems and can dangle. Hard links cannot cross filesystems.",
        {
          kind: 'kv',
          rows: [
            { k: 'Hard link', v: 'A new name for the same inode', note: 'Same filesystem only; link count increments. Both names are equally “the original”.', tone: 'accent' },
            { k: 'Link count', v: 'Number of directory entries referring to an inode', note: 'Reaches 0 → data blocks and inode are freed.' },
            { k: 'Symbolic link', v: 'A separate inode storing a path string', note: 'Resolution happens at access time; can point across filesystems or to a directory.', tone: 'good' },
            { k: 'Dangling symlink', v: 'The stored path no longer exists', note: 'The link itself is fine; opening it fails with ENOENT.' },
            { k: 'Which to use', v: 'Hard link for identity, symlink for indirection', note: 'Deleting the original name does not remove data that another hard link still names.' },
          ],
          caption: 'Two ways to give a file another name, with very different consequences for lifetime and resolution.',
        },
        remember('Hard link = same inode, new name. Symlink = new inode, stores a path. Data survives the original name only if a hard link still refers to its inode.'),
      ),
      step(
        'Crash problem',
        'The crash problem',
        "Creating a file takes several writes: the data block, the inode pointing to it, and its bit in the bitmap. Power can fail between any two. Inode first, bitmap second: a crash lets the allocator hand the same block to another file. Bitmap first, inode second: a leaked block. fsck scans all metadata to repair such states, which takes time proportional to the disk and may not recover everything.",
        {
          kind: 'path',
          nodes: [
            { label: '1 · write data block', detail: 'Bytes land in a free block; no metadata points to them yet.', state: 'done' },
            { label: '2 · update inode', detail: 'Inode now points at the block and is marked allocated.', state: 'active', badge: 'window' },
            { label: '3 · set bitmap bit', detail: 'Allocator learns the block is no longer free.', state: 'pending', badge: 'window' },
          ],
          callouts: [
            { label: 'Crash between 2 and 3', text: 'The block is in use by an inode but still marked free. A later allocation can overwrite live data.', tone: 'bad' },
            { label: 'Crash between 1 and 2', text: 'The block was never claimed by metadata. If it was already marked used, it is leaked until fsck scans.', tone: 'warn' },
            { label: 'fsck', text: 'Reads all inodes and bitmaps, checks counts and pointers, repairs or quarantines inconsistencies. Slow on big disks.' },
          ],
          caption: 'Three writes, two crash windows. fsck fixes the aftermath by scanning the whole filesystem.',
        },
        tradeoff('fsck makes a filesystem consistent after the fact; journaling is what makes the crash windows safe during the update.'),
      ),
      step(
        'Journaling',
        'Journaling and writeback',
        "A journal is a write-ahead log on disk. To change metadata, the filesystem first writes a transaction to the journal, then commits it with a checksum or commit record, and only then checkpoints the changes to their home locations. After a crash, replay finishes any committed transaction; incomplete ones are discarded. Ordered mode writes file data before metadata so a committed pointer never exposes stale bytes. The page cache holds dirty data until writeback.",
        {
          kind: 'fsblocks',
          flow: [
            { label: 'write journal', icon: 'journal' },
            { label: 'commit', icon: 'check' },
            { label: 'checkpoint', icon: 'folder' },
          ],
          groups: [
            {
              label: 'journal (write-ahead log)',
              note: 'first stop for metadata changes',
              icon: 'journal', tone: 'warn',
              blocks: [
                { label: 'TxBegin', detail: 'transaction descriptor', state: 'active' },
                { label: 'inode 42’, bitmap', detail: 'new metadata contents', state: 'dirty' },
                { label: 'TxCommit', detail: 'checksum + commit record', state: 'active' },
              ],
            },
            {
              label: 'home locations',
              note: 'checkpoint after commit',
              icon: 'folder', tone: 'neutral',
              blocks: [
                { label: 'inode table', detail: 'inode 42 updated', state: 'pending' },
                { label: 'data bitmap', detail: 'bit set', state: 'pending' },
                { label: 'data blocks', detail: 'file bytes (ordered mode writes first)', state: 'pending' },
              ],
            },
          ],
          caption: 'Write journal blocks → commit → checkpoint home locations. On recovery, replay committed transactions; discard the rest.',
        },
        remember('A filesystem is a data structure that must survive losing power at any instruction; journaling turns many scattered updates into one committed transaction.'),
      ),
    ],
    learn: [
      'How inodes, directories and data blocks fit together',
      'How VFS, bitmaps and hard links versus symlinks work',
      'Why crashes corrupt metadata and how journaling plus ordered writes prevent it',
    ],
    takeaways: [
      'A file is an inode plus data blocks; directories map names to inode numbers, and VFS gives every filesystem one API.',
      'Allocation updates several on-disk structures, so a crash between writes can double-allocate or leak blocks; fsck repairs by scanning.',
      'A write-ahead journal makes metadata updates atomic in practice: commit first, checkpoint later, replay on recovery; writeback moves page-cache data to disk.',
    ],
    quiz: {
      q: 'A filesystem writes a metadata change to its journal, commits the transaction, and crashes before updating the inode’s home location. What happens on recovery?',
      options: [
        'The filesystem discards the journal because the home location was never updated.',
        'Recovery replays the committed transaction from the journal and updates the home location.',
        'fsck must rebuild the entire inode table from scratch.',
        'The file data is lost because the bitmap was never updated.',
      ],
      answer: 1,
      explain: 'The commit record is the durability point. A committed transaction can be replayed after a crash; an uncommitted one is discarded. That is what makes the multi-block metadata update atomic.',
    },
  },

  // ───────────────────────────────────────────────────────────────────────────
  // Module 05 · Isolation & containers
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'ipc',
    module: 5,
    title: 'How Processes Talk',
    subtitle: 'Isolation is the point of processes, so communication needs a doorway. Pick the wrong one and you pay in copies, syscalls or bugs.',
    minutes: 9,
    steps: [
      step(
        'Doors',
        'Isolation needs a door',
        "Processes are isolated on purpose: one cannot read another’s memory by accident. Communication therefore needs a door provided by the kernel. The options differ in direction, message boundaries, speed and scope. Shared memory is fastest because after setup there is no kernel in the loop, but both sides must synchronise. Pipes, sockets and signals each copy or notify through the kernel.",
        {
          kind: 'cost',
          items: [
            { label: 'Shared memory (large messages)', value: 'fastest · no per-message copy', pct: 100, note: 'Kernel sets up the mapping once; then it is plain loads and stores. You supply the synchronisation.', tone: 'good' },
            { label: 'Pipe', value: 'one copy through a kernel buffer', pct: 48, note: 'One-way byte stream; simple between related processes.' },
            { label: 'Unix domain socket', value: 'one copy · bidirectional', pct: 42, note: 'Local, bidirectional, filesystem permissions or abstract names.' },
            { label: 'TCP socket over loopback', value: 'more layers + copies', pct: 30, note: 'Works across hosts; checksums, segments and routing.' },
            { label: 'Signal', value: 'a notification, not data', pct: 6, note: 'Tiny and asynchronous; carries only a number.' },
          ],
          caption: 'Illustrative throughput for bulk data. Small messages are dominated by syscall overhead, not copy bandwidth.',
        },
        tradeoff('Every IPC mechanism picks a point between speed and isolation: the fastest path is the one where the kernel gets out of the way, and that is where you take over the synchronisation.'),
      ),
      step(
        'Pipes',
        'Pipes: a one-way byte stream',
        "A pipe is a kernel buffer with two file descriptors: the write end and the read end. Bytes written go in order and are read as a stream, with no message boundaries. A typical Linux pipe buffer is 64 KB, and a full pipe blocks the writer. fork() shares the pipe: the child closes the read end, the parent closes the write end, and closing the last write end gives the reader EOF.",
        {
          kind: 'path',
          nodes: [
            { label: 'writer · fd[1]', detail: 'write() appends bytes to the pipe.', state: 'active' },
            { label: 'pipe buffer', detail: 'Bounded kernel ring, typically 64 KB; blocks writer when full.', state: 'active', badge: 'kernel' },
            { label: 'reader · fd[0]', detail: 'read() removes bytes in order; blocks when empty.', state: 'done' },
            { label: 'EOF', detail: 'All write ends closed → read() returns 0.', state: 'good' },
          ],
          callouts: [
            { label: 'Byte stream', text: 'No message boundaries. A 100-byte write may arrive as two reads; each read may combine several writes.' },
            { label: 'Backpressure', text: 'A full pipe blocks the writer, so a fast producer cannot run unboundedly ahead of a slow consumer.' },
            { label: 'Bidirectional?', text: 'No — a pipe is one-way. Use two pipes or a socketpair for a conversation.' },
          ],
          caption: 'A pipe is a bounded kernel buffer with two ends. It is not a file on disk.',
        },
        remember('A pipe turns writes into an ordered byte stream and blocks on full or empty. Closing the last writer is what turns a read into EOF.'),
      ),
      step(
        'Signals',
        'Signals: a knock on the door',
        "A signal is a small asynchronous notification delivered to a process: SIGINT from Ctrl-C, SIGCHLD when a child exits, SIGSEGV on a bad access. A handler registered with sigaction runs in the receiving process’s context at an arbitrary instruction, so it must be async-signal-safe. Standard signals are not queued: several identical signals may collapse into one. SIGKILL and SIGSTOP cannot be caught.",
        {
          kind: 'annotation',
          title: 'receiving and sending a signal',
          lines: [
            { text: 'void on_term(int sig) {            // runs asynchronously', state: 'active' },
            { text: '    write(2, "bye\\n", 4);          // async-signal-safe only', state: 'active' },
            { text: '}', state: 'active' },
            { text: 'sigaction(SIGTERM, &sa, NULL);     // install handler', state: 'done' },
            { text: 'kill(pid, SIGTERM);               // send from another process', state: 'done' },
            { text: '// SIGKILL cannot be caught, blocked or ignored', state: 'bad' },
          ],
          annotations: [
            { label: 'Async by nature', text: 'The handler can interrupt almost any instruction, so only async-signal-safe calls (like write and _exit) belong inside it.' },
            { label: 'Not a queue', text: 'Standard signals are bit flags: two SIGUSR1s delivered while one is pending may arrive as one.' },
            { label: 'Default actions', text: 'Terminate, ignore, stop or dump core — set by the signal and the process’s disposition.' },
          ],
          caption: 'Signals carry control information (a number), not application data.',
        },
        tradeoff('Signals are cheap and immediate but carry almost no information and interrupt arbitrary code; use them for control, not for data.'),
      ),
      step(
        'Shared memory',
        'Shared memory: fastest, trickiest',
        "Shared memory maps the same physical frames into two processes’ page tables. Reads and writes then look like ordinary memory accesses — no syscall and no copy per message. You create the region with shm_open or memfd_create, size it with ftruncate, and mmap it shared in both processes. The catch: the kernel does not order your accesses, so you supply locks, atomics or a ring-buffer protocol yourself.",
        {
          kind: 'layers',
          split: {
            left: {
              title: 'Process P1',
              kicker: 'page table',
              tone: 'accent',
              items: [
                { label: 'stack', detail: 'private frames', icon: 'stack' },
                { label: '0x7f00_0000', detail: 'shared ring buffer → frames 40–43', icon: 'ram', tone: 'accent' },
                { label: 'heap', detail: 'private frames', icon: 'heap' },
              ],
            },
            right: {
              title: 'Process P2',
              kicker: 'separate page table, same frames',
              tone: 'good',
              items: [
                { label: 'stack', detail: 'private frames', icon: 'stack' },
                { label: '0x7f10_0000', detail: 'shared ring buffer → frames 40–43', icon: 'ram', tone: 'good' },
                { label: 'heap', detail: 'private frames', icon: 'heap' },
              ],
            },
          },
          caption: 'Each process may map the shared region at a different virtual address; both point at the same physical frames.',
        },
        remember('Shared memory removes the kernel from the data path. That is exactly why you must bring your own synchronisation.'),
      ),
      step(
        'Sockets & queues',
        'Sockets and message queues',
        "Sockets are bidirectional endpoints. A Unix domain socket connects processes on one host and keeps filesystem permissions; a TCP socket connects hosts and adds routing, retransmission and flow control. Both use the same socket API: send/recv or read/write. A socket is a byte stream, so the receiver must frame messages itself. POSIX message queues instead preserve message boundaries and can assign priorities.",
        {
          kind: 'kv',
          rows: [
            { k: 'Unix domain socket', v: 'Local, bidirectional byte stream', note: 'Named in the filesystem or abstract namespace; fast, with permissions.', tone: 'good' },
            { k: 'TCP socket', v: 'Reliable, ordered byte stream across hosts', note: 'Same API; adds connections, retransmission, congestion control and framing work.' },
            { k: 'UDP socket', v: 'Datagrams: message boundaries, no delivery promise', note: 'Lower overhead; loss, duplication and reordering are yours to handle.' },
            { k: 'Message queue', v: 'Discrete messages with priorities', note: 'Preserves boundaries and order by priority; one message per receive.' },
            { k: 'Framing', v: 'Length prefix or delimiter inside a stream', note: 'A stream socket does not tell the receiver where one application message ends.' },
          ],
          caption: 'Stream sockets are pipes with addresses; message queues keep the boundaries that streams erase.',
        },
        remember('Sockets give one API for local and remote communication, but a stream does not preserve message boundaries; the application protocol has to.'),
      ),
      step(
        'Choosing',
        'Choosing a channel',
        "Choose by the shape of the problem. Related processes on one machine with streaming data: a pipe. A short notification: a signal. High-throughput, low-latency shared data: shared memory plus your own synchronisation. Request/response across machines: sockets. Structured messages with priorities: a message queue. Moving more data through the kernel costs copies and syscalls; moving less into the kernel costs you safety and convenience.",
        {
          kind: 'kv',
          rows: [
            { k: 'Shared memory', v: 'Best for large, frequent data between local processes', note: 'Fastest after setup; you own locking and lifetime.', tone: 'good' },
            { k: 'Pipe', v: 'Best for streaming between related processes', note: 'Simple, one-way, blocking backpressure; no message boundaries.' },
            { k: 'Unix socket', v: 'Best for local request/response or services', note: 'Bidirectional, permissions, same API as TCP.' },
            { k: 'TCP socket', v: 'Best for cross-host communication', note: 'Reliable stream; you handle framing and reconnects.' },
            { k: 'Signal', v: 'Best for a short asynchronous notification', note: 'No payload; handler restrictions apply.' },
            { k: 'Message queue', v: 'Best for discrete prioritized work items', note: 'Preserves message boundaries and priority order.' },
          ],
          caption: 'Match the mechanism to message size, direction, locality and how much safety you are willing to trade for speed.',
        },
        remember('Every IPC mechanism picks a point between speed and isolation.'),
      ),
    ],
    learn: [
      'Why IPC exists and what the kernel does for each mechanism',
      'How pipes, signals, shared memory, sockets and message queues differ',
      'How to pick a channel based on size, direction, locality and required safety',
    ],
    takeaways: [
      'Processes are isolated, so every IPC mechanism is a kernel-provided doorway with its own copy and notification cost.',
      'Pipes and sockets are byte streams, signals are tiny async notifications, shared memory is fastest but needs your own synchronisation.',
      'Every IPC mechanism trades speed against isolation and convenience; choose by message shape and trust boundary.',
    ],
    quiz: {
      q: 'Two local processes exchange multi-megabyte buffers many times per second with minimal latency. Which mechanism is fastest once set up, and what extra responsibility comes with it?',
      options: [
        'TCP sockets — the kernel handles all synchronisation.',
        'A pipe — it blocks automatically when full.',
        'Shared memory — the processes must provide their own synchronisation and lifetime protocol.',
        'Signals — they carry the buffer between processes.',
      ],
      answer: 2,
      explain: 'Shared memory maps the same frames into both address spaces, so data moves without a copy or syscall. The kernel does not order those accesses, so the processes must coordinate with locks, atomics or a carefully designed ring buffer.',
    },
  },

  {
    id: 'containers-and-vms',
    module: 5,
    title: 'Namespaces, Cgroups, Containers',
    subtitle: 'A container is not a small virtual machine. It is a normal process with a restricted view, a resource budget and fewer privileges.',
    minutes: 10,
    steps: [
      step(
        'VM vs container',
        'VM vs container',
        "A virtual machine runs a complete guest operating system on virtual hardware, with its own kernel. A container is a group of ordinary processes on the host kernel, given a restricted view of the system and a resource budget. VMs isolate strongly at the hardware boundary and cost gigabytes and seconds to boot. Containers start in milliseconds and cost megabytes, but share the host kernel and its bugs.",
        {
          kind: 'layers',
          split: {
            left: {
              title: 'Virtual machine',
              kicker: 'own kernel, virtual hardware',
              tone: 'accent', icon: 'server', flow: true,
              items: [
                { label: 'Application + libraries', detail: 'packaged inside the guest', icon: 'program' },
                { label: 'Guest kernel', detail: 'full operating system of its own', icon: 'kernel', tone: 'accent' },
                { label: 'Virtual CPU / RAM / NIC / disk', detail: 'emulated devices', icon: 'cpu' },
                { label: 'Hypervisor', detail: 'hardware-enforced boundary', icon: 'shield' },
                { label: 'Physical host', detail: 'isolation at the machine edge', icon: 'server' },
              ],
            },
            right: {
              title: 'Container',
              kicker: 'processes on the host kernel',
              tone: 'good', icon: 'container', flow: true,
              items: [
                { label: 'Application + libraries', detail: 'image layers, read-only', icon: 'program' },
                { label: 'Namespaces + cgroups', detail: 'restricted view and resource budget', icon: 'shield', tone: 'good' },
                { label: 'Host kernel', detail: 'shared with every other container', icon: 'kernel' },
                { label: 'Physical host', detail: 'isolation at the kernel syscall edge', icon: 'server' },
              ],
            },
          },
          caption: 'VMs virtualise hardware; containers virtualise the operating system’s view and budget.',
        },
        tradeoff('VMs isolate strongly at the hardware boundary and cost gigabytes and seconds to boot. Containers start in milliseconds because they are not a machine at all.'),
      ),
      step(
        'Hypervisor',
        'VMs and the hypervisor',
        "A hypervisor creates virtual CPUs, memory and devices for each guest. Type 1 runs directly on hardware — KVM, Xen, ESXi — while type 2 runs as an application on a host OS — VirtualBox, VMware Workstation. Hardware virtualisation (Intel VT-x, AMD-V) lets guest kernel instructions that would be privileged trap to the hypervisor, which emulates the effect. Second-level address translation (EPT/NPT) maps guest-physical to host-physical memory in hardware.",
        {
          kind: 'kv',
          rows: [
            { k: 'Type 1 hypervisor', v: 'Runs directly on hardware', note: 'KVM (Linux as host), Xen, ESXi. Lower overhead, data-centre default.', tone: 'accent' },
            { k: 'Type 2 hypervisor', v: 'Runs as an app on a host OS', note: 'VirtualBox, VMware Workstation. Convenient on a laptop; extra host layer.' },
            { k: 'Hardware virtualisation', v: 'Intel VT-x / AMD-V', note: 'Guest privileged instructions trap to the hypervisor instead of failing or running natively.' },
            { k: 'Second-level translation', v: 'EPT (Intel) / NPT (AMD)', note: 'Guest-physical → host-physical is translated in hardware, alongside the guest’s own page tables.' },
            { k: 'Virtual devices', v: 'virtio NIC, disk and console', note: 'Paravirtual drivers let the guest cooperate with the hypervisor instead of emulating real hardware.' },
          ],
          caption: 'The guest kernel believes it is privileged; the hypervisor and hardware make that belief safe.',
        },
        remember('A guest kernel thinks it is in charge, but every privileged operation is filtered by the hypervisor and every guest-physical address is translated again.'),
      ),
      step(
        'Namespaces',
        'Namespaces: what each one hides',
        "Namespaces decide what a process can see. A PID namespace gives a process its own process-ID tree, so its first process is PID 1 and it cannot see or signal outside. A network namespace owns interfaces, routes, ports and firewall rules. A mount namespace owns the mount table. UTS sets the hostname, IPC isolates message queues, and user namespaces map UIDs and GIDs to different values outside. One process can sit in several namespaces at once.",
        {
          kind: 'kv',
          rows: [
            { k: 'pid', v: 'Process IDs and visibility', note: 'First process becomes PID 1; processes outside are invisible and cannot be signalled.', tone: 'accent' },
            { k: 'net', v: 'Interfaces, routes, ports, firewall rules', note: 'Each namespace gets its own loopback and veth pairs; port 80 can repeat per namespace.' },
            { k: 'mnt', v: 'Mount table and filesystem view', note: 'This is how a container sees its image at / rather than the host root.' },
            { k: 'uts', v: 'Hostname and domain name', note: 'Lets each container have its own hostname.' },
            { k: 'ipc', v: 'System V IPC and POSIX message queues', note: 'Separates shared-memory segments and queues between containers.' },
            { k: 'user', v: 'UID/GID mapping and capabilities', note: 'Root (UID 0) inside can map to an unprivileged UID outside.', tone: 'good' },
          ],
          caption: 'Six namespaces in common use. They change what a process can name and see, not how much CPU or RAM it gets.',
        },
        remember('A namespace limits visibility and naming. It does not limit resources: two processes in different PID namespaces still compete for the same CPU and RAM.'),
      ),
      step(
        'Cgroups',
        'Cgroups: a budget, not a wall',
        "Control groups (cgroups) decide how much a process can use. A memory limit sets a ceiling; when the group reaches it, the kernel reclaims and then OOM-kills a process in the group. CPU limits combine quota (cpu.max: 50 ms of runtime per 100 ms period, for example) with relative weights (cpu.weight) used when the machine is busy. pids.max caps processes, and io.max caps block-device bandwidth.",
        {
          kind: 'kv',
          rows: [
            { k: 'memory.max', v: '512 MiB → OOM kill at the ceiling', note: 'When reclaim fails, a process in the cgroup is killed with SIGKILL; shells report exit 137.', tone: 'bad' },
            { k: 'cpu.max', v: '"50000 100000" → 50% of one CPU', note: 'Hard quota per period. Hitting it throttles the group until the next period; it does not kill anything.', tone: 'warn' },
            { k: 'cpu.weight', v: 'Relative share under contention', note: 'A weight of 400 gets roughly 4× the CPU of a weight of 100 when both are busy. No effect when idle.' },
            { k: 'pids.max', v: 'Maximum processes/threads in the group', note: 'Stops fork bombs from taking over the host.' },
            { k: 'io.max', v: 'Per-device bandwidth and IOPS caps', note: 'Keeps one noisy container from saturating the disk.' },
            { k: 'memory.events', v: 'Counters for high, max, oom and oom_kill', note: 'The first place to look when a container dies mysteriously.' },
          ],
          caption: 'Cgroups account for and enforce resource usage. They shape what a process can consume, not what it can see.',
        },
        remember('Memory limit hit → OOM kill inside the cgroup. CPU limit hit → throttling, not death. CPU weight only matters when the machine is contended.'),
      ),
      step(
        'Overlay layers',
        'Overlay filesystems and image layers',
        "Container images are stacked read-only layers: a base distribution, then a runtime, then your app. At run time an overlay filesystem merges those lower layers with a writable upper layer. Reads come from the merged view; the first write to a lower-layer file triggers copy-up into the writable layer. The image stays immutable and shareable, while each container gets a private thin layer of changes. Layers also share page cache.",
        {
          kind: 'fsblocks',
          groups: [
            { label: 'image layers · read-only (lowerdir)', note: 'shared by every container from this image', blocks: [ { label: 'L1', detail: 'base OS', state: 'used' }, { label: 'L2', detail: 'runtime + deps', state: 'used' }, { label: 'L3', detail: 'your app', state: 'used' } ] },
            { label: 'writable layer (upperdir)', note: 'private to this container', blocks: [ { label: 'U1', detail: 'new file', state: 'dirty' }, { label: 'U2', detail: 'modified /etc/config · copied up', state: 'dirty' } ] },
            { label: 'merged view', note: 'what the process sees at /', blocks: [ { label: '/app', detail: 'from L3', state: 'active' }, { label: '/etc/config', detail: 'from U2 (newer)', state: 'active' }, { label: '/tmp/out', detail: 'from U1', state: 'active' } ] },
          ],
          caption: 'Reads fall through to lower layers; writes land in the upper layer after a copy-up of the whole file.',
        },
        tradeoff('Copy-on-write layers make images small and start-up fast, but the first write to a lower-layer file copies it whole, and the writable layer grows with every changed file.'),
      ),
      step(
        'Seccomp & caps',
        'Seccomp and capabilities',
        "Root inside a container is not root on the host. Capabilities split the old all-powerful root into distinct powers: CAP_NET_BIND_SERVICE for low ports, CAP_SYS_ADMIN for mount and namespace operations, and so on. User namespaces map container UID 0 to an unprivileged host UID. seccomp attaches a BPF filter that allows or rejects system calls by number and arguments; a default Docker profile permits roughly 44 of the several hundred available calls. no-new-privileges blocks setuid escalation.",
        {
          kind: 'kv',
          rows: [
            { k: 'Capabilities', v: 'Split root into named powers', note: 'Containers start with a reduced set; CAP_SYS_ADMIN is the one to fear.', tone: 'accent' },
            { k: 'User namespace', v: 'Container UID 0 → unprivileged host UID', note: 'Even a breakout that keeps “root” has little power on the host.' },
            { k: 'seccomp', v: 'BPF allow-list of system calls', note: 'A default Docker profile permits around 44 calls; everything else gets EPERM or kills the process.' },
            { k: 'no-new-privileges', v: 'Block setuid/setgid escalation', note: 'A setuid binary inside the container cannot gain extra privileges.' },
            { k: 'Shared kernel', v: 'A kernel exploit can cross the container boundary', note: 'That is the shallowness of container isolation; VMs put a hypervisor in between.', tone: 'warn' },
          ],
          caption: 'Namespaces limit the view, cgroups limit the budget, capabilities and seccomp limit the actions.',
        },
        remember('A container is just processes with a restricted view and a budget: isolation is cheaper but shallower than a VM. Namespaces shape what it sees, cgroups what it uses, capabilities and seccomp what it may do.'),
      ),
    ],
    learn: [
      'Why a VM is heavier and more isolated than a container',
      'What Linux namespaces hide and what cgroups enforce',
      'How overlay layers, capabilities and seccomp shrink a container’s view, budget and powers',
    ],
    takeaways: [
      'A VM runs its own kernel on virtual hardware under a hypervisor; a container runs processes on the host kernel with a restricted view and budget.',
      'Namespaces decide what a process can see; cgroups decide how much CPU, memory, PIDs and I/O it can use.',
      'Overlay layers share read-only image content with copy-on-write changes, while capabilities, user namespaces and seccomp reduce what a container can do.',
    ],
    quiz: {
      q: 'A container has a 256 MiB memory limit and its main process is killed with exit code 137 while the host still has plenty of free RAM. What most likely happened?',
      options: [
        'The PID namespace ran out of process IDs.',
        'The cgroup memory limit was reached and the kernel OOM-killed the process (SIGKILL, 128 + 9 = 137).',
        'seccomp blocked the process from allocating memory.',
        'The overlay filesystem ran out of layers.',
      ],
      answer: 1,
      explain: 'Exit code 137 means the process was killed by SIGKILL (128 + 9). In a memory-limited cgroup, the kernel reclaims and then OOM-kills a group member when memory.max is reached, even if the host has spare RAM.',
    },
  },
];

export const LESSON_COUNT = LESSONS.length;
export const SEARCH_TOOLS = [
  { type: 'tool', id: 'scheduler', title: 'Scheduler Lab', href: '#/playground/scheduler', blurb: 'Build a process list and compare FCFS, SJF, STCF, RR and MLFQ tick by tick.', keywords: 'scheduler cpu fcfs sjf stcf round robin mlfq gantt turnaround response quantum playground lab' },
  { type: 'tool', id: 'paging', title: 'Page Replacement Lab', href: '#/playground/paging', blurb: 'Step through FIFO, LRU, Clock and OPT on an editable reference string; see Belady’s anomaly live.', keywords: 'paging page replacement fifo lru clock opt belady frames faults swap playground lab' },
  { type: 'tool', id: 'drill', title: 'OS Intuition Drill', href: '#/drill/intuition', blurb: 'Eight scenarios on scheduling, TLB, locks, deadlock, containers and copy-on-write.', keywords: 'drill quiz intuition mcq scenario practice test' },
];

export function getLesson(id) {
  return LESSONS.find((lesson) => lesson.id === id) || null;
}

export function getLessonPosition(id) {
  const index = LESSONS.findIndex((lesson) => lesson.id === id);
  if (index === -1) return null;
  const lesson = LESSONS[index];
  const module = MODULES.find((m) => Number(m.number) === lesson.module);
  const inModule = LESSONS.filter((l) => l.module === lesson.module);
  return {
    index,
    numberInModule: inModule.findIndex((l) => l.id === id) + 1,
    moduleCount: inModule.length,
    module,
    prev: index > 0 ? LESSONS[index - 1] : null,
    next: index < LESSONS.length - 1 ? LESSONS[index + 1] : null,
  };
}

/**
 * Build a flat search index. Pure and node-safe so tests can verify it.
 * Each entry has a lower-cased `haystack`; the UI never injects query text as HTML.
 */
export function buildSearchIndex(lessons = LESSONS, tools = SEARCH_TOOLS) {
  const entries = [];
  for (const lesson of lessons) {
    const chapter = `module ${lesson.module} lesson`;
    entries.push({
      type: 'lesson',
      id: `lesson:${lesson.id}`,
      lessonId: lesson.id,
      step: 1,
      title: lesson.title,
      context: `${chapter} · ${lesson.subtitle}`,
      snippet: lesson.subtitle,
      haystack: `${lesson.title} ${lesson.subtitle} ${lesson.learn.join(' ')} ${lesson.takeaways.join(' ')} ${lesson.quiz.q}`.toLowerCase(),
    });
    lesson.steps.forEach((st, index) => {
      entries.push({
        type: 'step',
        id: `step:${lesson.id}:${index + 1}`,
        lessonId: lesson.id,
        step: index + 1,
        title: st.title,
        context: `${lesson.title} · step ${index + 1}`,
        snippet: st.short,
        haystack: `${st.short} ${st.title} ${st.body} ${st.callout.text}`.toLowerCase(),
      });
    });
  }
  for (const tool of tools) {
    entries.push({
      type: 'tool',
      id: `tool:${tool.id}`,
      href: tool.href,
      title: tool.title,
      context: tool.type === 'drill' ? 'Drill' : 'Playground',
      snippet: tool.blurb,
      haystack: `${tool.title} ${tool.blurb} ${tool.keywords || ''}`.toLowerCase(),
    });
  }
  return entries;
}

export const TOTAL_STEPS = LESSONS.reduce((sum, lesson) => sum + lesson.steps.length, 0);
