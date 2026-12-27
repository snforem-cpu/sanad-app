.section .multiboot, "a"
.align 8
.long 0xe85250d6
.long 0
.long 24
.long -(0xe85250d6 + 24)
.short 0
.short 0
.long 8

.section .text
.code32
.global _start
.extern kernel_main
_start:
 mov %eax, sanad_boot_multiboot_magic
 mov %ebx, sanad_boot_multiboot_info
 cli
 lgdt gdt_pointer
 ljmp $0x08,$gdt_loaded
gdt_loaded:
 mov $0x10,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%fs
 mov %ax,%gs
 mov %ax,%ss
 mov $stack_top,%esp
 call kernel_main
1: cli
 hlt
 jmp 1b

.macro IRQ_ENTER
 push %ds
 push %es
 push %fs
 push %gs
 pushal
 mov $0x10,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%fs
 mov %ax,%gs
.endm
.macro IRQ_LEAVE
 popal
 pop %gs
 pop %fs
 pop %es
 pop %ds
.endm

.global page_fault_stub
.global syscall_stub
.extern syscall_handler
.extern page_fault_handler
page_fault_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 mov %cr2,%ecx
 lea 52(%esp),%edx
 push %edx
 push %eax
 push %ecx
 call page_fault_handler
 add $12,%esp
 IRQ_LEAVE
 add $4,%esp
 iret

.global general_protection_stub
.global double_fault_stub
.extern general_protection_handler
.extern double_fault_handler
general_protection_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 lea 52(%esp),%edx
 push %edx
 push %eax
 call general_protection_handler
 add $8,%esp
 IRQ_LEAVE
 add $4,%esp
 iret
double_fault_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 lea 52(%esp),%edx
 push %edx
 push %eax
 call double_fault_handler
 add $8,%esp
 IRQ_LEAVE
 add $4,%esp
 iret

.global invalid_tss_stub
.global segment_not_present_stub
.global stack_segment_stub
.extern invalid_tss_handler
.extern segment_not_present_handler
.extern stack_segment_handler
invalid_tss_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 lea 52(%esp),%edx
 push %edx
 push %eax
 call invalid_tss_handler
 add $8,%esp
 IRQ_LEAVE
 add $4,%esp
 iret
segment_not_present_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 lea 52(%esp),%edx
 push %edx
 push %eax
 call segment_not_present_handler
 add $8,%esp
 IRQ_LEAVE
 add $4,%esp
 iret
stack_segment_stub:
 IRQ_ENTER
 mov 48(%esp),%eax
 lea 52(%esp),%edx
 push %edx
 push %eax
 call stack_segment_handler
 add $8,%esp
 IRQ_LEAVE
 add $4,%esp
 iret

.global timer_irq_stub
.extern timer_irq_handler
timer_irq_stub:
 IRQ_ENTER
 push %esp
 call timer_irq_handler
 add $4,%esp
 IRQ_LEAVE
 iret

.global syscall_stub
syscall_stub:
 IRQ_ENTER
 push %esp
 call syscall_handler
 add $4,%esp
 IRQ_LEAVE
 iret

.section .usertext,"ax"
.align 4096
.global user_entry
.global user_fault_resume
.extern user_protected_word
.extern user_page
user_entry:
 mov $0x23,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%fs
 mov %ax,%gs
 int $0x80
 movl $0xBAD0C0DE,user_protected_word
user_fault_resume:
 movl $0xC0FFEE11,user_page
 movl $10000000,%ecx
2: loop 2b
 int $0x80
1: jmp 1b


.global task_a_entry
.global task_b_entry
.global task_a_fault_resume
.global task_b_fault_resume
.extern task_a_counter
.extern task_b_counter
 .align 4096
task_a_entry:
 mov $0x23,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%fs
 mov %ax,%gs
 movl $0xBAD0A001,task_b_counter
task_a_fault_resume:
 movl $0xA11CE,task_a_counter
 mov $1,%eax
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $3,%eax
 mov $1,%ebx
 mov $0xA11CE,%ecx
 int $0x80
 cmp $0,%eax
 jne 3f
4: mov $4,%eax
 int $0x80
 cmp $0xB0B,%eax
 jne 4b
 mov $5,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 movl $0xCAFE,task_a_counter
 mov $5,%eax
 mov $1,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 mov $6,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xA11CE,task_a_counter
 jne 3f
 mov $6,%eax
 mov $1,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xCAFE,task_a_counter
 jne 3f
 mov $0x20,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x20,%eax
 mov $1,%ebx
 int $0x80
 cmp $1,%eax
 jne 3f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xA11CE,task_a_counter
 jne 3f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xCAFE,task_a_counter
 jne 3f
 mov $0x22,%eax
 mov $0,%ebx
 mov $0,%ecx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xA11CE,task_a_counter
 jne 3f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x22,%eax
 mov $1,%ebx
 mov $0,%ecx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xCAFE,task_a_counter
 jne 3f
 mov $0x23,%eax
 mov $1,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x23,%eax
 mov $1,%ebx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x24,%eax
 mov $1,%ebx
 mov $0,%ecx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x30,%eax
 mov $0,%ebx
 mov $task_a_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x30,%eax
 mov $1,%ebx
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x30,%eax
 mov $0,%ebx
 mov $task_a_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x31,%eax
 mov $task_a_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x31,%eax
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $1,%eax
 jne 3f
 mov $0x33,%eax
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $2,%eax
 jne 3f
 cmp $3,task_a_counter
 jne 3f
 mov $0x35,%eax
 mov $task_a_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xA11CE,task_a_counter
 jne 3f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x35,%eax
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 3f
 cmp $0xCAFE,task_a_counter
 jne 3f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x34,%eax
 mov $1,%ebx
 mov $task_a_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x32,%eax
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x37,%eax
 mov $1,%ebx
 int $0x80
 cmp $0,%eax
 jne 3f
 mov $0x20,%eax
 mov $1,%ebx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x31,%eax
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x35,%eax
 mov $task_a_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $-1,%eax
 jne 3f
 mov $0x33,%eax
 mov $task_a_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $1,%eax
 jne 3f
 cmp $1,task_a_counter
 jne 3f
 mov $0,%ebx
 mov $2,%eax
 int $0x80
3: mov $1,%ebx
 mov $2,%eax
 int $0x80
5: jmp 5b
 task_a_profile_name: .ascii "profile"
task_a_posts_name: .ascii "posts"
.align 4096
task_b_entry:
 mov $0x23,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%fs
 mov %ax,%gs
 movl $0xBAD0B001,task_a_counter
task_b_fault_resume:
 movl $0xB0B,task_b_counter
 mov $1,%eax
 int $0x80
 cmp $1,%eax
 jne 7f
 mov $3,%eax
 mov $0,%ebx
 mov $0xB0B,%ecx
 int $0x80
 cmp $0,%eax
 jne 7f
8: mov $4,%eax
 int $0x80
 cmp $0xA11CE,%eax
 jne 8b
 mov $5,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 movl $0xFACE,task_b_counter
 mov $5,%eax
 mov $1,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 mov $6,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xB0B,task_b_counter
 jne 7f
 mov $6,%eax
 mov $1,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xFACE,task_b_counter
 jne 7f
 mov $0x20,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x20,%eax
 mov $1,%ebx
 int $0x80
 cmp $1,%eax
 jne 7f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xB0B,task_b_counter
 jne 7f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xFACE,task_b_counter
 jne 7f
 mov $0x22,%eax
 mov $0,%ebx
 mov $0,%ecx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xB0B,task_b_counter
 jne 7f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x22,%eax
 mov $1,%ebx
 mov $0,%ecx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x21,%eax
 mov $1,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xFACE,task_b_counter
 jne 7f
 mov $0x23,%eax
 mov $1,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x23,%eax
 mov $1,%ebx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x24,%eax
 mov $0,%ebx
 mov $0,%ecx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x30,%eax
 mov $0,%ebx
 mov $task_b_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x30,%eax
 mov $1,%ebx
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x30,%eax
 mov $0,%ebx
 mov $task_b_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x31,%eax
 mov $task_b_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x31,%eax
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $1,%eax
 jne 7f
 mov $0x33,%eax
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $2,%eax
 jne 7f
 cmp $3,task_b_counter
 jne 7f
 mov $0x35,%eax
 mov $task_b_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xB0B,task_b_counter
 jne 7f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x35,%eax
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x21,%eax
 mov $0,%ebx
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $4,%eax
 jne 7f
 cmp $0xFACE,task_b_counter
 jne 7f
 mov $0x23,%eax
 mov $0,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x34,%eax
 mov $0,%ebx
 mov $task_b_profile_name,%ecx
 mov $7,%edx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x32,%eax
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x37,%eax
 mov $1,%ebx
 int $0x80
 cmp $0,%eax
 jne 7f
 mov $0x20,%eax
 mov $1,%ebx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x31,%eax
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x35,%eax
 mov $task_b_posts_name,%ecx
 mov $5,%edx
 int $0x80
 cmp $-1,%eax
 jne 7f
 mov $0x33,%eax
 mov $task_b_counter,%ecx
 mov $4,%edx
 int $0x80
 cmp $1,%eax
 jne 7f
 cmp $1,task_b_counter
 jne 7f
 mov $50000000,%ecx
9: incl task_b_counter
 loop 9b
 mov $0,%ebx
 mov $2,%eax
 int $0x80
7: mov $1,%ebx
 mov $2,%eax
 int $0x80
10: jmp 10b


task_b_profile_name: .ascii "profile"
task_b_posts_name: .ascii "posts"

.section .data
.align 8
gdt:
 .quad 0x0000000000000000
 .quad 0x00CF9A000000FFFF
 .quad 0x00CF92000000FFFF
 .quad 0x00CFFA000000FFFF
 .quad 0x00CFF2000000FFFF
.global gdt_tss_descriptor
gdt_tss_descriptor:
 .quad 0
gdt_end:
gdt_pointer:
 .word gdt_end-gdt-1
 .long gdt

.section .bss
.align 4
.global sanad_boot_multiboot_magic
sanad_boot_multiboot_magic:
 .long 0
.global sanad_boot_multiboot_info
sanad_boot_multiboot_info:
 .long 0
.align 16
.skip 262144
.global kernel_stack_top
kernel_stack_top:
stack_top:
.section .note.GNU-stack,"",@progbits
