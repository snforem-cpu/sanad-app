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

.global page_fault_stub
.extern page_fault_handler
page_fault_stub:
 pushal
 mov 32(%esp),%eax
 push %eax
 mov %cr2,%eax
 push %eax
 call page_fault_handler
 add $8,%esp
 popal
 add $4,%esp
 iret

.section .rodata
.align 8
gdt:
 .quad 0x0000000000000000
 .quad 0x00CF9A000000FFFF
 .quad 0x00CF92000000FFFF
gdt_end:
gdt_pointer:
 .word gdt_end-gdt-1
 .long gdt

.section .bss
.align 16
.skip 16384
stack_top:
.section .note.GNU-stack,"",@progbits
